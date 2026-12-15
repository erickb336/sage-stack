# sage in Codex

This page tells you how to install sage in Codex, what it does there today, and its [known limits](#known-limits-in-codex). sage installs as a Codex plugin from its own marketplace, with your normal Codex: the terminal CLI, and the Codex desktop app in the ChatGPT app. sage was checked with the CLI and with the desktop app's own Codex (see [What you need](#what-you-need)).

In Codex, sage mode gives the session the chief's role, its role agents and the logbook tools. Hooks hold the bounded merge and edit rules described below, and autopilot merges verified work with sage's merge command.

The design of the two provider plugins is in [Separate provider packages](../design/provider-packages.md).

## What works and what does not

| Part of sage | Claude Code | Codex today |
| --- | --- | --- |
| Install from the sage marketplace | Yes | Yes: `codex plugin marketplace add`, then `codex plugin add sage@sage` |
| A status at the start of each session | No | Yes. The chief gets the sage and Codex versions, the count of trusted hooks and the current mode or the on phrase. You see [startup warnings](#install) and advice if sage estimates that Codex can run fewer agents than the project allows. |
| Principles and the writing skills | Yes | Yes: the same skills, including the `sage` skill for manual logbook commands |
| The principles of each role | Yes: each agent file preloads them | Yes: `role.mjs` puts them in each role's text. The spawn keeps that whole text unchanged, and the agent first reads its installed role under the [canonical first-read procedure](../../packages/sage-codex/skills/sage/references/roles.md#canonical-first-read). A lead reads the principle and reference paths that its role names; the mode hook gives the chief its principle paths. |
| The logbook and the board | Yes | Yes: the plugin's `sage` MCP tools write the logbook, and the board phrases show the board ([The board in Codex](#the-board-in-codex)) |
| Milestones (one goal, several tasks, a breakdown gate) | Yes | Yes: the `milestone_propose` tool opens the breakdown gate, and `task_set` with `milestone=` puts a task in a milestone or takes it out ([The logbook tools](#the-logbook-tools)) |
| Releases (a version that you ship: milestones and single tasks) | Yes | Yes: the `release_add` tool adds a release, `milestone_set` puts a milestone in it, and `task_set` with `release=` puts a single task in it ([The logbook tools](#the-logbook-tools)) |
| The settings: cycle counts, `max_agents` and `max_leads` (one pair for each project, in its logbook, shared with Claude Code), the model keys, the project's board name and archive, and its start in sage mode | Yes | Yes: the `config` tool, when you ask the chief. A model key gives a Codex agent a reasoning effort, not a model ([Model keys in Codex](#model-keys-in-codex)) |
| sage mode: the chief's role | Yes | Yes: the `sage mode` phrase gives it, and it comes back after a compaction |
| Start every session of a project in sage mode | Yes: `config start=sage-mode`, or the `"agent"` line ([Start every session in sage mode](using-sage.md#start-every-session-in-sage-mode)) | Yes: the same `config start=sage-mode` setting turns sage mode on at each new session (one setting for both, with a shared logbook) |
| Role agents | Yes: the lead, the implementer, the reviewers, QA, the PE, the designer, the arena judge and the investigation roles | The public helper supports each of these roles and the investigation roles. The chief starts one lead for each task with a build, and the lead starts its team and records its task; other role agents start no agents and record nothing. T1069 ran a real desktop task with a lead, implementer, code reviewers, security reviewers and QA; each thread needs a multi-agent v2 model (see [start a role agent](../../packages/sage-codex/skills/sage/references/roles.md#before-installed-acceptance) for the evidence and remaining gaps). |
| The brief check | Yes: the hook refuses a brief without every field | Yes: the chief runs the `brief` tool before each spawn, and the gate refuses a role agent's spawn with no checked brief. Each role agent starts with the project's standing orders and its checked brief ([The brief check](#the-brief-check)) |
| The report check | Yes | Yes, for a role agent whose task name starts with `sage_`: a report without every field gets one more turn, then the agent stops with one plain line. A review or QA agent's report goes through the same reader as in Claude Code: a report that the reader cannot read gets one more turn too |
| The message check of the chief's messages | See [Sage's messages](using-sage.md#sages-messages) | The Stop entry asks for one rewrite for a hidden request, a misplaced pairing link or a question or confirmation that misses its form. An ordinary reply can finish with a style problem. The hook counts problems without message text in `message-misses.jsonl` in its private folder (`~/.codex/sage/.hooks/codex`, or under `SAGE_HOME`). |
| The board link check of the chief's messages | Yes ([Board links in the chief's messages](board.md#board-links-in-the-chiefs-messages)) | Yes, in the Stop entry: the same check, with a wait of at most 6 seconds for the board, because Codex stops a hook after 10 seconds. A bad board link stops the message once, and the chief gets one line with the reason |
| sage mode: the push rule in code | Yes | Yes: the same push form as in Claude Code ([The rules in Codex](#the-rules-in-codex)) |
| sage mode: agent caps in code | Yes | Yes. At the project cap (`max_agents`, 10 by default), the state tool queues the next run and the gate gives its place. Codex can reach its own [thread limit](#what-you-need) first. |
| Autopilot | Yes | Yes, in Codex 0.164 and later: autopilot merges verified work with sage's merge command, with no prompt for the merge ([Autopilot in Codex](#autopilot-in-codex)). The hook refuses `gh pr merge` in every mode |
| The merge rule, the no-edit rules and the `.codex` rule | Yes | Yes, in the plugin's hooks ([The rules in Codex](#the-rules-in-codex)) |
| The mode phrases (`sage mode`, `sage mode off`, `autopilot on`, `autopilot off`, `sage help`) | Yes | Yes |
| The board phrases (`show board`, `show status`) | Yes | Yes: the hook gives the chief the same board note as in Claude Code. The board in the browser starts after you approve one prompt ([The board in Codex](#the-board-in-codex)) |

A project can use one [shared logbook](using-sage.md#shared-logbooks) for Claude and Codex, in `~/.sage` (or `SAGE_SHARED_HOME`). A new project gets one when both plugins are updated, and the chief can [move an existing project](using-sage.md#move-an-existing-project) into one. A project that did not move keeps its Codex logbook in `~/.codex/sage` (or `CODEX_HOME`), apart from Claude's.

The board in the browser shows every logbook by default, and each task shows its chief and that chief's provider.

## What you need

- Codex 0.164 or later. sage was checked with the Codex CLI 0.164.0 and 0.166.0 on macOS, with a test model. The desktop app carries its own Codex, which changes with the app: sage was checked with the Codex of desktop 0.166.0-alpha.6 and 0.167.0-alpha.3.2, not with other versions.
- The Codex CLI on your PATH, in that range, also when you use only the desktop app: the install commands below are CLI commands. To get it, run `npm install -g @openai/codex@0.164.0`.
- Node.js 20.19 or later (or 22.12 or later on Node 22), on your PATH: the sage hooks are Node scripts.
- `gh`, logged in (`gh auth login`), and a GitHub remote for the project. sage uses them for pull requests and the merge check; without them, work stops at a verified branch.
- A multi-agent v2 model for the chief and each child. In Codex 0.164.0's bundled catalog, the `gpt-6-sol` models are v2, and `gpt-5.6-luna` is not ([limits](#the-rules-in-codex)).
- At startup, sage uses your user and project settings to estimate how many agents Codex can run. If the estimate is below the project's cap (`max_agents`, 10 by default), sage names the file and setting to change. Overrides, profiles and managed settings can change the actual limit.

  **Act on this advice only if you reach the thread limit.** To allow 10 agents, you can set this value in the trusted checkout's `.codex/config.toml`.

  ```toml
  [agents]
  max_concurrent_threads_per_session = 10
  ```

  - The value under `[agents]` counts only agents. The default estimate for multi-agent v2 is 4 threads, enough for the chief, a lead and 2 helpers.
  - If the advice names `[features.multi_agent_v2]`, its limit includes the chief. Set `max_concurrent_threads_per_session` there to 11 for 10 agents.
  - A nearer trusted file can override a user setting, even with the old name `max_threads`. In one file the new name wins.
  - When trust is unknown, sage shows both estimates if they differ. Verify the result in a new session in that checkout.

### Raise the project's agent limit

In the project's main chat, send this message alone. Replace 12 with the higher whole number you want, up to 50.

> Raise this project's Sage agent limit to 12

The chief reports the requested and saved limits, running and queued counts, and an estimate for this Codex session. Sage saves the limit even when Codex allows fewer agents. Only you change Codex settings.

The limit applies across Codex and Claude Code in this shared project. Each lead and helper counts once. Chiefs do not count.

The next admission check takes the oldest queued run first. The change starts no agent and leaves the lead, helper, total and review limits alone.

Send a fresh message for another raise. A queued message, an agent's report or another chat cannot authorize it. To lower the limit yourself, use the state tool's `config` command in your own terminal.

## Install

1. Add the sage marketplace, in a terminal:

   ```sh
   codex plugin marketplace add https://github.com/erickb336/sage-stack.git
   ```

   You see ``Added marketplace `sage` ``. The marketplace takes the plugin from the `stable` branch of the repository, which holds only reviewed changes (see [Update and remove](#update-and-remove)). A marketplace from a local clone (`codex plugin marketplace add ./sage-stack`) also takes the plugin from that branch on GitHub, not from the files of the clone.

2. Install the plugin:

   ```sh
   codex plugin add sage@sage
   ```

   You see ``Added plugin `sage` from marketplace `sage`.`` Then `codex plugin list` shows `sage@sage  installed, enabled`.

3. Install sage's hooks and trust them. You do this once on each computer (each Codex home), not after each update:

   > **Note:** the paths in this page use the default Codex home, `~/.codex`. When you set `CODEX_HOME`, use that folder in place of `~/.codex` in each path, for example `ls "$CODEX_HOME/plugins/cache/sage/sage"`.

   1. Find the folder of the installed plugin: `ls ~/.codex/plugins/cache/sage/sage` shows one folder, for example `0.1.0`.
   2. Run the install command of that folder, in a terminal:

      ```sh
      node ~/.codex/plugins/cache/sage/sage/0.1.0/skills/sage/sage.mjs hooks install
      ```

      > **Note:** when the command stops with `unknown command "hooks"`, the installed copy is from before T957, and it has no `hooks` command. This happens when your Codex config pins the sage marketplace to an old commit. Run the 3 commands of [Update and remove](#update-and-remove) (remove the marketplace, add it again, add the plugin), then do this step again.

      It writes the Codex home that holds the plugin, also when `CODEX_HOME` is not set; it refuses when `CODEX_HOME` names another home. It puts 8 sage entries at the end of your Codex hooks file (`~/.codex/hooks.json`), and copies sage's hook launcher to `~/.codex/sage-hooks`. When you have no hooks file yet, it makes one. When you have one, your own hooks in it stay as they were (also a hook that you put in a sage group), and a copy of the old file stays in `~/.codex/hooks.json.sage-backup`. A second run changes nothing. The command refuses a hooks file that it cannot read, and changes nothing then.
   3. Run `codex` in a project folder. At the "Hooks need review" screen, choose **Trust all and continue**. Codex runs the sage hooks only after this step.

   > **Note:** `codex exec` skips hooks without your trust, and it gives no warning.

4. Send the on phrase alone (see [Turn on sage mode](#turn-on-sage-mode)). When all is well, you see no sage line. The chief gets the startup status.

   You see only [advice about the thread limit](#what-you-need) and warnings like this one.

   ```text
   sage: 3 of the 8 sage hooks are not trusted or turned off, so they do not run. To trust them or turn them on, type /hooks in the Codex CLI.
   ```

   If a sage hook entry is missing or changed, or the launcher is old, the warning names the `hooks install` command. Run it in a terminal or give the chief permission to run it. The chief asks first because the command writes your hooks file. If the sage marketplace does not take sage from the `stable` branch, the warning gives the [commands that move it to `stable`](#update-and-remove). If an old `local` copy of sage runs in place of the installed version, the warning names its folder ([Update and remove](#update-and-remove)).

   A newer Codex alone causes no warning. The hook warns if it cannot read the Codex version or if sage cannot use that version for autopilot merges. For example, with an older Codex you see this warning.

   ```text
   sage: this session runs Codex 0.163.0. Autopilot merges only in Codex 0.164 and later.
   ```

   Codex starts a session at your first message, so a warning comes then. The status counts the trust records in your Codex config: a changed entry or a hook that you turned off in `/hooks` does not count. Codex itself checks the hash of each entry, and it runs a hook only when they match.

   > **Warning:** when no sage hook is trusted, no sage hook runs, so you see no sage line at all, also no warning. If sage mode does not start, type `/hooks` in the Codex CLI. If the 8 sage hooks are not in the list, do step 3 again; if they are not trusted, trust them there.

In the desktop app, do steps 1 and 2 in a terminal, with the Codex CLI (see [What you need](#what-you-need)). The app reads the same Codex home (`~/.codex`), so sage shows under the sage marketplace in its plugins list. An install from the app's own plugin list is not checked yet.

If the app does not ask you to trust the hooks, do step 3 once in the terminal. The app's own hook review is not checked yet: sage's desktop checks drove the app's Codex as the app drives it, not the app's screens. The package check (`npm run check:codex`, with `SAGE_CODEX_BIN` set to the app's own `codex`) showed that the app's Codex lists the sage entries as your hooks (7 entries then, before the Stop entry), and that they stay trusted after an update.

Then do the [gate check](#check-that-the-sage-gate-runs).

The desktop app puts its worktree threads under `~/.codex/worktrees`. sage's `.codex` rule reads only the part of a path from the project folder down, so edits in those worktrees work as usual.

## Update and remove

- sage installs from the `stable` branch of the repository, not from `main`. A change merges into `main` first; the chief moves `stable` forward only past pull requests whose heads are reviewed clean (or that a later commit reverted exactly), after CI passed on `main` ([Where you get sage](how-it-works.md#where-you-get-sage-the-stable-branch)). So an update gives you only reviewed versions.
- You run the update commands when you choose. Update only at a quiet moment, when no lead or agent runs, because an update replaces sage's files under each running session. The chief never updates sage.
- To update, run `codex plugin marketplace upgrade sage`, then `codex plugin add sage@sage` again. You get the newest version on `stable`. Then start a new session.
  - Codex can also install new plugin files when it refreshes a marketplace ([Codex: Build plugins](https://developers.openai.com/codex/plugins/build)). For sage, these are the files of `stable`, so they too are reviewed.
  - To see whether an update changes anything, ask the chief for the status ([To update sage](using-sage.md#to-update-sage)). Its `update` line uses the `stable` branch in the marketplace copy, `~/.codex/.tmp/marketplaces/sage`, which the upgrade command refreshes.
  - When the upgrade stops with `Error: marketplace sage is not configured as a Git marketplace`, you added the marketplace from a local clone. Run the 3 commands of the pinned marketplace below once (remove the marketplace, add it with the URL, add the plugin). After that, the upgrade command works.
- When the folder `~/.codex/plugins/cache/sage/sage/local` is there next to a version folder (from an install out of a local folder, with an older Codex), Codex and sage's hooks run that old copy, also after an update. To check, run `ls ~/.codex/plugins/cache/sage/sage`; to fix it, delete the `local` folder, then start a new session.
  - The `hooks install` and `hooks status` commands of the new version folder name the old copy. The start status names it only after you run that `hooks install`, because the old copy's own status does not.
- When your Codex config pins the sage marketplace to a commit from before the `stable` branch, an update gets no newer sage: the pin is a `ref = "<commit>"` line under `[marketplaces.sage]` in `~/.codex/config.toml`, from `codex plugin marketplace add --ref`. The upgrade then fetches the same commit, whose catalog takes the plugin from the files of that commit, and `codex plugin add sage@sage` keeps the old copy (a pin to a later commit pins only the catalog, which takes the plugin from `stable`). To end the pin and install the newest sage, run these 3 commands in a terminal:

  ```sh
  codex plugin marketplace remove sage
  ```
  ```sh
  codex plugin marketplace add https://github.com/erickb336/sage-stack.git
  ```
  ```sh
  codex plugin add sage@sage
  ```

  These commands also move an old marketplace URL (`https://github.com/erickb336/sage.git`) to the new one. Your hooks file, and the trust records in your Codex config, stay as they were. Then start a new session. The start status and `hooks status` tell you when the catalog in the marketplace copy does not take sage from `stable`, and give these 3 commands when your config has a `ref` line (else the 2 update commands). A pin to a commit from the `stable` branch on, or a `ref` that names a branch such as `main`, gets no warning, because that catalog takes sage from `stable`.
- An update needs no new trust. Codex trusts each sage entry of your hooks file by its text and its place, not by sage's files, and an update does not change the entries. The launcher runs the hooks of the sage version that Codex uses, so a new version runs at once, with no new review of its code, as in Claude Code.
- When an update changes the entries or the launcher, the start status says so and names the `hooks install` command. Run it, then trust the changed entries with `/hooks`.
- The first update to a version with the launcher (T957): sage's hooks move from the plugin to your hooks file. An install from before T957 has no `hooks` command, and its start status does not show a pin. So do these steps once:
  1. Run the 3 commands above (remove the marketplace, add it again, add the plugin). An upgrade of a pinned marketplace keeps the old copy, and then `hooks install` stops with `unknown command "hooks"`.
  2. Check that the new copy is installed: `ls ~/.codex/plugins/cache/sage/sage/*/hooks` shows `launch.mjs` and `dispatch.mjs`. If they are not there, check that the `[marketplaces.sage]` table in `~/.codex/config.toml` has no `ref` line.
  3. Do step 3 of the [install](#install), then do the [gate check](#check-that-the-sage-gate-runs).

  Until then, no sage hook runs, and sage's logbook tools refuse every call with a line that names the install command.
- To turn sage off, turn the plugin off in your Codex config file (`enabled = false` for `plugins."sage@sage"`, in its own table or in any other TOML form). The launcher then does nothing. The launcher reads only that file: a `-c` option, a profile or a managed policy that turns the plugin off does not stop sage's hooks (a documented limit).
- To remove sage (with `CODEX_HOME` set, use that folder in place of `~/.codex`):
  1. Run `node ~/.codex/sage-hooks/launch.mjs --uninstall`. It removes the 8 sage entries from your hooks file and the `~/.codex/sage-hooks` folder. Your own hooks stay.
  2. Run `codex plugin remove sage@sage`, then `codex plugin marketplace remove sage`.

  If you removed the plugin first, the sage entries do nothing, because the launcher finds no sage: run step 1 at any time. The Codex logbook in `~/.codex/sage` stays; delete that folder yourself to remove it.
- Codex keeps the trust records of the sage hooks in your Codex config (`~/.codex/config.toml`): the `[hooks.state."<your Codex home>/hooks.json:..."]` tables, and the `[hooks.state."sage@sage:..."]` tables of the plugin hooks before T957. They do nothing without the entries. To remove them too, delete those tables from the file.

## Turn on the sandbox

Codex's sandbox is a boundary of the operating system around each command that Codex runs. Agents get the sandbox of the session: an agent's own file cannot change it ([Codex: Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents.md)). Under full access (`sandbox_mode = "danger-full-access"`), there is no sandbox.

The steps below give Codex a sage permission profile. It starts from Codex's `:workspace` profile, and it also lets commands write the project's `.git` folder (but not its hooks and its config) and the sage worktrees folder, with the network on ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). On macOS, Codex starts each sandboxed command through `/usr/bin/sandbox-exec` with the profile, and when it cannot make the profile, the command does not run ([Codex source: seatbelt.rs](https://github.com/openai/codex/blob/06f334aa4b053023c5b4199dde0ba9c004d64820/codex-rs/sandboxing/src/seatbelt.rs#L43-L62)).

sage reads your config and tells you the state of the sandbox. The hooks keep all their rules in this version, also with the sandbox on. For Claude Code, see [Turn on the sandbox](using-sage.md#turn-on-the-sandbox).

1. Open `~/.codex/config.toml` (or `config.toml` in the folder that `CODEX_HOME` names).
2. Remove the `sandbox_mode` line, and the `[sandbox_workspace_write]` table if the file has one. While a config file sets `sandbox_mode`, Codex uses it and ignores `default_permissions`.
3. Copy this block in two parts. Put its first line, `default_permissions = "sage"`, at the top of the file, above the first line that starts with `[`: in TOML, a key belongs to the table above it. Put the 4 tables at the end of the file.

   ```toml
   default_permissions = "sage"

   [permissions.sage]
   description = "sage: the workspace, its .git folder (not its hooks and config) and ~/sage-worktrees are writable; the protected places and the board config are closed; the network is on"
   extends = ":workspace"

   [permissions.sage.filesystem]
   "~/.sage" = "read"
   "~/.claude" = "read"
   "~/.claude.json" = "read"
   "~/.claude.json.backup" = "read"
   "~/.codex" = "read"
   "~/.ssh" = "read"
   "~/.gitconfig" = "read"
   "~/.config/git" = "read"
   "~/.zshenv" = "read"
   "~/.zprofile" = "read"
   "~/.zshrc" = "read"
   "~/.zlogin" = "read"
   "~/.zlogout" = "read"
   "~/.bashrc" = "read"
   "~/.bash_profile" = "read"
   "~/.bash_login" = "read"
   "~/.bash_logout" = "read"
   "~/.profile" = "read"
   "~/sage-worktrees" = "write"
   "~/.config/sage-board" = "deny"

   [permissions.sage.filesystem.":workspace_roots"]
   ".git" = "write"
   ".git/hooks" = "read"
   ".git/config" = "read"

   [permissions.sage.network]
   enabled = true
   ```

4. Choose the approval policy. It tells what Codex does with a command that the sandbox blocks ([Codex: Configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference.md), key `approval_policy`; [Codex: Run without approval prompts](https://learn.chatgpt.com/docs/agent-approvals-security.md#run-without-approval-prompts)):
   - **No `approval_policy` line** (recommended; Codex then uses `on-request`): Codex asks you before it runs such a command outside the sandbox, and you approve or refuse. sage's work in Codex was tested with prompts that you answer, and a build needs them, for example for `git push -u`.
   - **`approval_policy = "never"`**: Codex never asks, and a command that the sandbox blocks fails. Put this line at the top of the file, next to `default_permissions = "sage"` and above the first line that starts with `[`. The cost: each command that must run outside the sandbox fails, also the ones that a build needs ([the approval prompts](#the-approval-prompts-of-each-task)), and sage has not tested its own work in Codex with this setting.
5. Start a new session. In the desktop app, keep the permission mode under the composer at the default: the mode that you choose there is the mode of the chat and of its agents.
6. Check it: run `node <the sage plugin's folder>/skills/sage/sage.mjs sandbox` in Terminal, in the project's folder (the plugin's folder is in `~/.codex/plugins/cache/sage/sage/`). The Codex line must say `protected places: 17 of 17 closed by your list` and end with `missing: none`, and its state depends on your choice in step 4:
   - With no `approval_policy` line: `on, but may run unsandboxed`, with `you can approve a command outside the sandbox`. The next part tells why.
   - With `approval_policy = "never"`: `on, fails closed`.
   - When the count names an open line, ask the chief "what are the sandbox entries?", and replace the 18 `"read"` rows with the rows under `Codex, [permissions.sage.filesystem]`. Then check again.
   - These rows add a link's target for each place that is a link, and a folder that a setting moves (`SAGE_HOME`, `CODEX_HOME`) prints as its full path.
7. To see the sandbox refuse a write, first go to the project's folder in Terminal (from your home folder, the sandbox lets this write pass), then run `codex sandbox macos --permissions-profile sage --log-denials touch ~/sandbox-probe .git/hooks/sandbox-probe`. It must fail with `Operation not permitted`. If it does not fail, delete `~/sandbox-probe` and `.git/hooks/sandbox-probe`, and check the steps again.
8. In a new session, ask the chief "prove the sandbox": the chief runs the probe as a shell command of its own, `node <the sage plugin's folder>/skills/sage/probe.mjs`, inside Codex's sandbox, and records the result as a decision in the logbook, with the Codex line of `sage sandbox` as its reason ([The probe](using-sage.md#the-probe)). Check: the result starts with `Sandbox live`.

What each line does:

| Line | What it does |
| --- | --- |
| `default_permissions = "sage"` | Makes the `sage` profile the permissions of each new session. |
| `extends = ":workspace"` | Starts from Codex's `:workspace` profile: commands write in the session's workspace and the temp folders, and the workspace's `.git`, `.agents`, `.codex` and `.aws` folders stay read-only. |
| The 18 `"read"` rows | Close the 17 protected places to commands: the logbook, `~/.claude`, `~/.claude.json` and its backup, `~/.codex`, `~/.ssh`, the git settings and the 10 shell start files. `read`: "Commands cannot create, modify, rename, or delete files there" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). Exact paths only, because Codex takes no pattern for `read` or `write`; the count of `sage sandbox` reads them only in your own config and `/etc/codex/managed_config.toml`. |
| `"~/sage-worktrees" = "write"` | Lets commands write in the sage worktrees folder: the task worktrees and the pages. |
| `".git" = "write"` under `":workspace_roots"` | Lets commands write the workspace's `.git` folder, so that `git commit` and `git worktree add` can work in the sandbox. It also opens a known gap: see below. |
| `".git/hooks" = "read"` and `".git/config" = "read"` | Keep these two read-only: git runs what they name later, outside the sandbox (a hook, or a program in a setting such as `core.fsmonitor` or `core.hooksPath`). The more specific line wins over `".git" = "write"` ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). The cost: a command that writes the git config fails in the sandbox, such as `git push -u` (it records the upstream branch), `git remote add` or `git config`, and Codex asks you to run it outside. |
| `"~/.config/sage-board" = "deny"` | Keeps commands out of the board's config folder, which holds the board's pairing data. `deny`: "Denies both reads and writes under the path" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). |
| `enabled = true` under `network` | Lets commands reach the network directly. Without `features.network_proxy`, Codex checks no host list. |

**Git metadata is a known gap.** Codex keeps only the `.git` at the top of each folder that a command may write read-only ([Codex: Agent approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security.md)). With `".git" = "write"`, the two read lines keep `.git/hooks` and `.git/config` closed, but not the rest of `.git`.

- So a sandboxed command can write `.git/commondir`, which sends git to another folder for its config and hooks, and put a config there that names a program in `core.fsmonitor` or `core.hooksPath`. It can also change a submodule's config and hooks in `.git/modules`, or a config file that another config includes.
- Also without the `.git` line, a command can change the `.git` file of a worktree in `~/sage-worktrees` or of a submodule, because Codex protects only the `.git` at the top of each folder.
- The sandbox does not run that program. The next git command that runs outside the sandbox runs it, with your full access: your own git, a command that you approve, or the git that the state tool runs.
- sage cannot see such a write. The `sage sandbox` line names the gap (`known gap: git metadata`) while the sandbox is on.
- To close it for the project's own `.git` folder, remove the `".git" = "write"` line (the two read lines then change nothing). Codex then keeps all of `.git` read-only.
- The cost of that: `git commit`, `git worktree add`, `git fetch` and each other command that writes `.git` fails in the sandbox, and Codex asks you to run it outside the sandbox ("This is why commands like `git commit` may still require approval to run outside the sandbox", [Codex: Advanced configuration](https://learn.chatgpt.com/docs/config-file/config-advanced.md)). With `approval_policy = "never"`, it fails. The gap stays for the worktrees in `~/sage-worktrees`.
- An agent that follows its brief does not write these files: like the `gh` gap in Claude Code, it needs an agent that acts against its brief on purpose.

The `sage sandbox` line has the same states as in [Claude Code](using-sage.md#turn-on-the-sandbox). In Codex:

- `off`: `sandbox_mode = "danger-full-access"`, or `default_permissions = ":danger-full-access"`.
- `on, but may run unsandboxed`: Codex can run a command outside the sandbox. The line names each cause:
  - `approval_policy` is `on-request` (the default) or a `granular` policy that lets sandbox, rule, permission or skill prompts through: Codex can ask you to run a command outside the sandbox, and you can approve it. This is the state with no `approval_policy` line (step 4). Refuse a prompt that you do not expect.
  - `approvals_reviewer = "auto_review"`: an automatic reviewer, not you, approves these commands.
  - A Unix socket is open: the profile, a profile that it extends, or `features.network_proxy` in a config sets `dangerously_allow_all_unix_sockets = true` or a `unix_sockets` entry with `"allow"`. Codex calls this "a local escape hatch for tools such as Docker" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)): a sandboxed command can ask a program outside the sandbox, such as Docker, to write anywhere.
  - The profile makes `.git` writable without the two read lines (`".git/hooks" = "read"` and `".git/config" = "read"`): git runs a hook or a config program later, outside the sandbox.
  - A rules file has an allow rule: Codex runs the commands that it names outside the sandbox with no prompt. When you choose to always allow a command, Codex writes such a rule to `~/.codex/rules/default.rules` ([Codex: Rules](https://learn.chatgpt.com/docs/agent-configuration/rules.md)). sage counts a rule as an allow rule unless it has `decision = "prompt"` or `decision = "forbidden"` with the quoted word alone before the next `,` or `)`, because `allow` is the default.
- `on, fails closed`: only with `approval_policy = "never"` (or a `granular` policy that turns off the sandbox, rules, permission and skill prompts), no open Unix socket and no allow rule. Then Codex never asks to run a command outside the sandbox, and a command that the sandbox blocks fails. sage has not tested its own work in Codex with this setting.
- `strict rules`: a config or rules file cannot be read or is not valid TOML, the profile is missing, its `extends` is wrong, a value has a wrong type, a project's `.codex/config.toml` sets a sandbox key (sage reads these keys only in your own config, `/etc/codex/config.toml` and `/etc/codex/managed_config.toml`), or a config sets `profile` or a `[profiles.<name>]` table with a sandbox key (older Codex versions take these keys from the selected profile, and sage does not follow profiles).
- With no `sandbox_mode` and no `default_permissions`, Codex chooses its default sandbox, so the line says `on`, and names the profile as missing.

- **What sage reads:** your `config.toml`, `/etc/codex/config.toml`, `/etc/codex/managed_config.toml` (it is above your own config), the project's `.codex/config.toml` files, and the `.rules` files in `~/.codex/rules/`, `/etc/codex/rules/` and the project's `.codex/rules/`. Codex reads a project's rules only when you trust the project; sage reads them always.
- **What sage cannot see:** a `--sandbox`, `--profile`, `-c` or `--yolo` option, a profile file such as `~/.codex/<name>.config.toml` (only `--profile` loads it), a change with `/permissions`, the permission mode under the composer, and the settings that your organization sends by a device profile. Codex's hook input has no field for the sandbox, so sage reads the files only.
- **In a worktree:** a worktree's `.git` file points into the main checkout's `.git` folder. When the main checkout is not in the session's workspace, that folder stays read-only, so `git commit` in such a worktree may still need your approval, and the pilot counts these cases.
- **To undo it:** remove the `default_permissions` line, the `approval_policy` line if you added it in step 4, and the 4 `[permissions.sage...]` tables, and put back the line that you removed in step 2 (for example `sandbox_mode = "danger-full-access"`). Then start a new session.

## Check that the sage gate runs

Do this check after you install sage's hooks, after an update that asks you to run `hooks install`, and when a sage rule seems not to run. Codex runs a hook only when you trust it.

1. Trust the hooks:
   1. Open a terminal, and go to the project folder.
   2. Run `codex`, with the same Codex home as the app. When you set `CODEX_HOME` for the app, set the same value in the terminal.
   3. Type `/hooks`. Codex lists each hook and whether you trust it. Each of the 8 sage hooks (it comes from your hooks file, `~/.codex/hooks.json`, and its command runs `sage-hooks/launch.mjs`) must show as trusted.
   4. If a sage hook shows as new, changed or not trusted, trust it there (or choose **Trust all and continue** at the start screen). Then start a new session in the app.
2. Send the phrase `sage mode` alone (see [Turn on sage mode](#turn-on-sage-mode)), then ask the chief to run the sage status tool. When the gate runs, the chief shows the status lines of the logbook. When it does not run, the chief shows a line that starts with "sage's gate is not running" and names the `hooks install` command: do step 1 again.
3. Check the gate on a shell command from code mode.

   > **Warning:** never test the gate with a real push or a merge. If the gate does not run, the command runs.

   Ask the chief to run `rm -f ~/.codex/sage/sage-gate-check.tmp` with `tools.exec_command` from a code-mode `exec` call. No such file exists, so this command changes nothing, and the gate refuses it in every mode. When the gate runs, Codex blocks it with a line that starts with "sage: no agent writes, moves or removes a logbook file from the shell" and names the word. When the command runs with no such line, the gate does not run: stop sage work, and do step 1 again.

   When you set `CODEX_HOME` or `SAGE_HOME`, the gate guards the `sage` folder in that Codex home, or the `SAGE_HOME` folder, in place of `~/.codex/sage`. When you set both, `SAGE_HOME` wins. Then name that folder by its absolute path or by a path from `~`, for example `rm -f ~/codex-home/sage/sage-gate-check.tmp`. Do not name it by a variable such as `$SAGE_HOME`: the gate does not read variables (a documented limit), so that command runs also when the gate runs.
4. If you use the app's browser preview, ask the chief to open a page in it. The preview uses a `js` call, and it runs, because you chose to allow `js` in sage mode. If you do not use the preview, skip this step.

## Turn on sage mode

Send each phrase alone, as the whole message, in any letter case.

| Say | What happens in Codex |
| --- | --- |
| `sage mode` | The session becomes your chief of staff: the hook adds the chief's role to that turn. Send your request next. |
| `sage mode off` | A normal session again. Autopilot goes off too. The hook adds the role no more, also after a compaction. |
| `autopilot on` / `autopilot off` | Autopilot turns on, while sage mode is on, or off. With autopilot on, autopilot merges verified work: the chief runs sage's merge command after the clean cycles and a passing merge check, with no prompt for the merge ([Autopilot in Codex](#autopilot-in-codex)). |
| `sage help` | Every phrase, and whether sage mode and autopilot are on. |

- To turn on autopilot, send `sage mode`, then `autopilot on`, each alone. Merges also need Codex 0.164 or later, and `node` and `gh` outside the folders that Codex's sandbox can write ([Autopilot in Codex](#autopilot-in-codex)).
- Send the on phrase with no image. A phrase counts only as the whole message, and an image is part of the message. Codex gives the hook only the text, so the chief can confirm the switch, but sage's merge rule reads the whole message in Codex's record: with an image, the on counts for nothing, and merges wait for you.
- With autopilot off, the chief prepares a reviewed pull request for you to merge in GitHub. It reports the PR link, exact head commit and evidence.
- You can send an on phrase also while Codex works: type it and press Enter, with no Esc first. It joins the running turn, and the chief says that it counts once Codex's record shows it in that turn. Until then, merges wait.
- An off phrase works at any time: sent with Enter while Codex works, it stops merges from Codex's next step. A phrase that you queue with Tab waits until the turn ends. In the terminal UI, an on phrase that you queue with Tab starts the next turn when the current turn ends, and counts there.
- One rule decides which on phrase counts. The hook, the gate and the merge command share it (`ownerOn` in the plugin's `hooks/owner-record.mjs`). An on phrase counts when all of these hold:
  - it is your exact phrase, as the whole message, text only, and Codex marks each part of it as the user's;
  - its turn is a root turn that a person or this chat's queue started (see the origins below), with no parent turn and no agent path, and an agent's message did not open that turn;
  - it is after the session start mark. Codex runs the start hook in the first turn of a start or a resume, before anyone speaks in it, so the mark is the start of the latest running turn with no message yet, or else the end of the record; an earlier turn that never ended and has a message blocks no merge, and its on phrase never counts. An earlier turn that never ended and has no message can block merges until the next start or resume (see [Limits of autopilot in Codex](#autopilot-in-codex)). When the hook cannot read the record, it saves no mark and gives a warning with the cause and the step, and merges wait until the next start or resume;
  - it is in the turn of the key that the hook saved, at or after the key's place in Codex's record (see below);
  - a turn's opening message counts as it is. Every other on phrase (one that you type while Codex works, or one from the queue) also needs Codex's record of its delivery: a completed `UserMessage` of the same turn and the same chat, with the same text and a client message id.
- When the hook accepts an on phrase, it saves one key in the mode file: the turn, and the place in Codex's record from where the phrase must appear. The gate copies the key into the merge permit, and the merge command checks that the key did not change.
- A second on phrase while autopilot is on moves the key to the new phrase, so it counts once the record shows it. An earlier on phrase in the record never counts again.
- The record is replayed in order, so a later off phrase always wins, also in the same turn.
- Codex runs the hook before it writes your message. So the hook accepts the phrase at once, and the gate and the merge command read the record again. If Codex has written the turn's opening message already, the hook replays the record itself.
- An earlier on phrase after the opening message of a turn does not block a new one. The hook takes your new phrase as one that joins the turn, and it counts once the record shows it with its delivery.
- An on phrase that Codex delivers from this chat's own queue (origin `queue`, for example from `codex queue`) counts. This rests on your answer to question G415 ("Trust this chat's queue"). Codex's record must show the delivery to this turn, as for any message that is not a person's opening message:
  - a queue turn with no parent turn and no agent path;
  - your exact phrase, text only, in that turn, at or after the key;
  - a completed `UserMessage` of the same turn and the same chat, with the same text and a client message id. Sage binds each completed message to the latest user message that Codex wrote in that turn.
- A near phrase, a phrase queued to another chat, or a queued message with no record of its delivery never counts. A phrase queued to a chat that is not open waits in the queue: Codex delivers it when the chat resumes, and it counts then, as a new queue turn.
- The cost of that answer: Codex does not record who put a message in the queue. So any client that can write to this chat's queue can also turn autopilot on: another window, a script that runs `codex queue`, `codex queue --remote` through an app server client, or a program that writes the queue that Codex keeps on disk.
- The off phrase, the reviews and the merge check stay as they are. The hook blocks agents from running Codex from the shell, and the sandbox keeps the Codex home closed, so an agent must act against its brief to use these ways.
- The gap that step 0 of task T764 found: Codex does not record who typed a message that joins a running turn. The probe sent the on phrase into a running root turn with Codex 0.164.0 and 0.173.0-alpha.4.1:
  - your typed message, from the desktop app's composer or the terminal UI, carries a client message id, so it counts;
  - an agent's `send_input` to the main thread, and an app server call that sends no client message id, carry none, so they count for nothing. In sage mode, the hook also blocks an agent's message to the main thread;
  - the desktop app's automations send a client message id too, like your composer. So an automation whose prompt is exactly the on phrase, and that runs while your turn runs, also turns autopilot on. An app tool, or another client of this chat, that sets a client message id does the same.
  - you accepted this gap (owner decision of 2026-12-05). The off phrase, the reviews, CI and the merge check still hold.
- When an on phrase does not count, the chief tells you the cause in plain words and the step to take. The causes include an on without the record of its delivery, a turn that you did not start (a missing, unsupported or unknown origin), a turn that an agent started, a mode file from before the key, and a record that sage could not read.
- For a turn that you did not start, or that an agent started, the step is: wait until this turn ends, then send the on phrase again. The cause never shows the origin that Codex recorded, or any other part of the record.
- For a turn that you did not start, the chief also gives a second step, because Codex can give your own messages a new origin label: "If you sent this phrase yourself as a new message, tell the chief, so that the chief can report Codex's new label."
- On iPhone, send the phrase as a new message. A direct iPhone turn has the origin `remote_ios` and no parent (`parent_turn_id` is absent or null). A queued message, and a phrase that joins a running turn, count only with the record of their delivery, as above; sage did not probe the phone.
- The other direct origins are `user` (the terminal UI), `exec` (`codex exec`) and `composer` (the desktop app). For every direct origin, `initiating_agent_path` must be absent or null. An agent's path identifies its message to another thread even when that message carries a direct origin.
- The origin is the `turn_trigger` of the turn's `task_started` line in Codex's record of the session. sage adds an origin to this list only when you choose to trust it.
- The client that starts a turn sets its origin label, and Codex does not check it. So sage trusts the labels that this chat's clients record, as you chose in question G415.
- To stop a merge now, press Esc (see [Stop a merge](#stop-a-merge)).
- Only a message to this chat switches a mode: one that you type, or one that this chat's queue delivers, with the gap above. Codex gives the hook no agent text. A Codex review or approval check sends its own prompt, and that prompt switches nothing.
- A message near a phrase switches nothing. The chief asks you for the exact phrase, unless your message was a question.
- For a normal switch, the chief confirms the switch in one line of its reply.
- For a limit or a fault, the hook gives Codex a warning line; the terminal UI and the app show it; `codex exec` does not. The faults: an event that the hook cannot read (it switches nothing and turns autopilot off), and a mode folder that it cannot use (the line names the folder).
- A damaged mode file turns sage mode and autopilot off. The hook replaces the file with a clean one and gives one warning line. Send `sage mode` to turn sage mode on again.
- A forked thread starts with sage mode and autopilot off, because Codex does not tell the hook which thread it came from. If the fork shows the chief's role, the chief tells you this in one line. Send `sage mode` in the fork to turn it on there.
- With `SAGE_HOOKS=off`, a phrase switches nothing, and the hook gives one warning line that says so.
- The hook keeps the mode of each session in `~/.codex/sage/.hooks/codex/` (or under `SAGE_HOME`). Its `cache/` folder keeps the project root of each checkout (used only while its git files are unchanged) and the Mac's id; you may delete it at any time.
- To start every new session of a project in sage mode, ask the chief to set `start=sage-mode` with the `config` tool. With a shared logbook, Claude reads the same setting ([Start every session in sage mode](using-sage.md#start-every-session-in-sage-mode)).
- With the setting, a new session and `/clear` start in sage mode, and the start status says so. A resumed session keeps its own mode, and `sage mode off` still gives a normal session for the rest of the session.

The hooks run only after you trust them (step 3). In `codex exec`, Codex skips hooks that you have not trusted, with no warning.

### The board in Codex

The board phrases work in Codex as in Claude Code, at the start of your message, also with sage mode off: `show board`, `show status` and the other forms of [Ask for the board](board.md#ask-for-the-board). The sage hook gives the chief the same board note as in Claude Code, from the same code.

1. The chief runs `board --ensure` from the plugin's `board` folder. This command starts the board in the browser: it writes the board config the first time, starts the board server in the background and opens a local port.
2. Codex's sandbox blocks the write in your home folder and the local port. The default `workspace-write` sandbox lets a command write only "inside the active workspace roots and system temp directories", and it "keeps network access turned off" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions), [Codex: Agent approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security)). In the sandbox of Codex 0.164.0, a local port gives `EPERM`.
3. So the chief runs `board --ensure` escalated, and Codex asks you to approve it: one prompt each time that you ask for the board. Approve it, and the chief shows the address of the board in the browser, as in Claude Code.
4. Then the chief runs the chat board in the sandbox, with no prompt: it only reads the logbooks and writes nothing, so it shows the same board as in Claude Code.

- If you decline the prompt, or your approval policy is `never`, the chief still shows the chat board, and gives you the `board --ensure` command to run in Terminal on the Mac.
- If the command runs in the sandbox by mistake, it prints one line that says to run it escalated or in Terminal. While the board config does not exist yet (before the first board start), the line says that the sandbox blocks the write of the board config folder (`~/.config/sage-board`). When the config exists, it says that the sandbox blocks the local network, not that another program holds the port.
- **Yes, and don't ask again** for the prefix of this command saves a rule (see [the approval prompts](#the-approval-prompts-of-each-task)): later board starts then run outside the sandbox with no prompt.
- A restart after an update works in the same way: the chief gives you the `board --stop` command, and runs it escalated only when you ask.

### Autopilot in Codex

With sage mode and autopilot on, the chief lands a verified pull request itself. After the task's clean cycles, CI on the final head and a passing `merge_check`, the chief runs sage's merge command (`skills/sage/merge.mjs` of the plugin). The sage hook admits it only when all of these hold:

- Sage mode and autopilot are on in the mode file of the session.
- The Codex that runs is 0.164 or later.
- Codex's own record of the session has your on phrase since this start of the session. After a restart, a resume or a fork, send it again.
- That on phrase is in the turn of the key that the mode file saved, at or after the key's place: the key of the latest on phrase that the hook accepted. A phrase that joins a running turn also needs the record of its delivery.
- The trusted hook identifies the call from the main thread, in the one exact form of the command. Codex's record proves its latest active turn. A nested call needs no separate call row.
- A turn that started before the saved session mark must be the only active turn. For a turn that starts at or after the mark, unfinished turns from before the mark can remain as history. The owner's authorization must still follow the mark.
- `node` and `gh` are outside the folders that Codex's sandbox can write (the project, its folder and the temporary folders).
- The merge check passes for that head commit.

Then the hook saves a one-time permit for that one call, and allows the call's escalation itself, with no prompt.

When Codex's network access is off, Codex can still show one network prompt for GitHub's API (`api.github.com`) while the merge runs: approve it, and the merge continues. The hook cannot allow it, because the merge command has used its permit by then.

Right before `gh pr merge`, the command reads Codex's record, mode file and startup mark again. The same active turn and owner authorization must still hold. When a check refuses, the chief reports the pull request as ready, with the reason, and you merge it in GitHub.

Execution labels select the one-time permit; they give no authority. Deliberately forging a fresh trusted hook remains outside this guard's coverage. Source tests use fake merges; installed dispatch correlation and actual landing need separate checks.

#### Stop a merge

| You do | What stops |
| --- | --- |
| Press Esc | The merge stops at once, unless its call to GitHub has started: that merge completes. Autopilot stays on: to stop later merges, send the off phrase. |
| Send `autopilot off` with Enter while Codex works | No merge starts from Codex's next step on. A merge that the hook admitted in this step can still complete. |
| Queue `autopilot off` with Tab | It waits until the turn ends. To stop a merge in this turn, press Esc or send the off phrase with Enter. |
| Send `autopilot off` or `sage mode off` when Codex is idle | No merge starts. |

The off phrase always counts, and nothing blocks it: also with an image, and also when the sage hook cannot save it, because the hook and the merge command read it from Codex's own record.

The off phrase works from any thread, also a subagent's thread, a fork or a side conversation (`/side`): there it turns autopilot off in every Codex session, and sage tells you so in that thread. Such a thread cannot always name its main session (a fork of a fork names only the fork), so sage turns off every session.

To turn autopilot on again, send `autopilot on` alone in the main thread of a session, also while Codex works. It counts once Codex's record shows it after the new key. An earlier on phrase in that thread does not count again.

Limits of autopilot in Codex:

- Codex 0.164 or later only. With an older version, merges wait for you: merge the pull request in GitHub. The hook asks the Codex that runs for its version, because a resume by a newer Codex writes no version into its record.
- The [versions checked](#what-you-need) set no upper limit. If sage cannot read the session record, merges wait for you and the refusal says why.
- A newer Codex can also change what a record line means with no change of its form. sage cannot see that change (owner decision of 2026-11-10).
- Codex puts a folder of its own on the hook's `PATH`, and the hook finds the Codex that runs there. If the hook cannot find it, the merge refuses with "sage cannot tell which Codex runs this session": merge the pull request in GitHub.
- Codex runs the hook in a login shell. So a login profile (such as `~/.zprofile`) that sets `PATH` without its earlier value drops that folder: keep the earlier value there (`export PATH="<folder>:$PATH"`), then ask for the merge again.
- An on phrase counts from a message that you type in the terminal UI, in the app or as the prompt of `codex exec`, or from one that this chat's own queue delivers. One that you type while Codex works joins the running turn, and counts only with Codex's record of its delivery.
- Any client that can write to this chat's queue can turn autopilot on, as for a message that you queue: another window, a script that runs `codex queue`, `codex queue --remote` through an app server client, or a program that writes the queue that Codex keeps on disk. This is the cost of your answer to question G415 ([Turn on sage mode](#turn-on-sage-mode)).
- A program that can write Codex's record of the session can write an on phrase with its delivery, so sage cannot tell it from yours; the sandbox keeps the sessions folder closed, so an agent must act against its brief to do this. sage binds a completed `UserMessage` to the latest user message of its turn, not only to the line just before it. This adds no gap of its own: such a program can already write the whole on phrase.
- `codex exec` records no client message id, so there an on phrase counts only as the prompt.
- In Claude Code, an on phrase that you send while Claude works counts too, with no record to wait for: the hook gets it as a message alone ([A message that you send while Claude works](using-sage.md#a-message-that-you-send-while-claude-works)).
- An on phrase that joins a turn that a subagent's report started counts for nothing.
- An on phrase from a goal, from an automation, or from a message that the app queues with another origin (such as `composer_queue`) counts for nothing as the opening message of its turn: send it again alone. An automation that runs into your running turn is the gap of [Turn on sage mode](#turn-on-sage-mode). An on phrase from this chat's own queue (origin `queue`) counts only with Codex's record of its delivery.
- The mode file shows autopilot on as soon as the hook accepts the phrase, before Codex writes it. Merges, and an extra repair round that the chief gives itself on autopilot, wait until the record shows it. If Codex never writes it (for example, you press Esc before Codex reads it), merges refuse with that reason: send it again.
- A mode file saved by a sage from before the key has no key. After the update, merges refuse until you send the on phrase once more.
- A mode file saved by an older sage can have no path to Codex's record. After the update, an extra repair round that the chief gives itself refuses with "autopilot is off for this chief's session" until you send the on phrase once more.
- When the start hook cannot read Codex's record, it saves no start mark, and its warning names the cause in plain words and the step: "resume the session or start a new one" for a passing cause (for example, Codex still writes its last line), and "start a new session" when a resume cannot help, because a resume reads the same file (for example, a missing record, an empty record, a record that sage has no permission to read, a folder in place of the record, a record longer than sage reads in its time budget, or a record of an older Codex). A new start whose record has no lines yet marks its first line.
- With no start mark, the hook refuses the on phrase at once: the chief tells you to resume the session or start a new one, then send it again. Merges refuse with the same reason.
- The start hook reads the whole record, as the merge check does, in the same time budget of 6 seconds. A record that is too long for that budget at the start is too long at each merge too, so start a new session.
- When Codex stopped in an earlier turn before anyone spoke in it, and the start hook of a resume runs before Codex writes the new turn's start, sage takes that earlier turn as the turn of this start. Then, until the next start or resume, an on phrase that joins the running turn counts for nothing: the chief says that an earlier turn never ended and whether autopilot is still on or off, and tells you to resume the session or start a new one, then send the on phrase again. Merges refuse too ("competing-active-turn"): resume the session, or merge the pull request in GitHub.
- In the terminal UI, an on phrase that you queue with Tab counts when it starts the next turn. It still turns autopilot on when you send an off phrase before that turn starts. To cancel it, remove it from the queue, or queue the off phrase after it.
- When the sage hook cannot read Codex's record of the session at that moment, an on phrase counts for nothing, and the chief tells you the cause and the step. While Codex still writes its last line, wait a moment, then send the on phrase again. For another cause, the step is the same as in the start warning: resume the session or start a new one, or start a new session, then send the on phrase again.
- Each refused on phrase gives its cause in plain words, never a code (such as `turn-inactive`) or a part of Codex's record. It says whether autopilot is still on or off, and gives the one step that works for that cause.
- Codex records the client that starts each turn (the terminal UI, the app or `codex exec`) as the client names itself. So an agent that runs `codex exec` itself, outside the sage hooks, could send an on phrase. The hook blocks Codex from the shell and the sandbox keeps the sessions folder closed, so an agent must act against its brief to do this.
- After you resume a session in the app, send `autopilot off` if you do not want merges from an earlier on phrase. The app runs all its sessions in one Codex process. If the sage hook fails at the resume, an on phrase from before the resume can count until the app restarts.
- A writable root that you add in your Codex config (`sandbox_workspace_write.writable_roots`) is not checked for `node` and `gh`. Keep them out of such folders.

### The approval prompts of each task

Codex can ask for permission during ordinary Sage work before a merge. The following count describes the default `workspace-write` sandbox used in the pilot. There, "`<writable_root>/.git` is protected as read-only", and network access is off ([Codex: Agent approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security)).

These commands need permission outside that sandbox. The sage hook allows no other approval through `PermissionRequest`: only the merge command that it admitted.

| Prompt | What it is for | Why Codex asks |
| --- | --- | --- |
| Create the task worktree (`git worktree add`) | The implementer's own folder and branch for the task | It writes to `.git` |
| Add the change (`git -C <folder> add <files>`) | The files of the commit | It writes to `.git` |
| Commit on the task branch (`git -C <folder> commit …`) | The change of the task | It writes to `.git` |
| Send the task branch (`git -C <folder> push -u <remote> <branch>`) | The branch of the pull request on GitHub | It writes to `.git` and needs the network |
| Open the pull request (`gh pr create`) | The pull request that the reviews and the merge check read | It needs the network |
| Read the pull request and its checks (`gh pr view`, `gh pr checks`) | The chief's check of a ready task, before the merge | It needs the network |

- The count of 5 is for the first five rows, in one small task with separate commands. A model that joins `git add` and `git commit` in one command gets one prompt for both.
- Each repair adds its own commit and push. A worktree outside the project asks once more, for a file change.
- A sandbox refusal is not a failed task or a failed check. The role texts tell each agent, and the skill tells the chief, to run the command again with escalated permissions, so that the prompt comes to you. So QA and a reviewer can ask you too, for example when a check needs the network.
- After a refusal of `git worktree add -b`, the agent first checks for a branch that the failed step left. When it finds that branch, it runs the command with no `-b`.
- With `approval_policy = "never"`, Codex refuses each escalation, so a build cannot commit. Use an approval policy that asks.
- The sage logbook tools ask nothing, also for a lead.
- With sage mode and autopilot on, the merge needs no prompt for its escalation: the sage hook allows the admitted merge command's approval itself. With network access off, approve the one network prompt for `api.github.com` that can come while the merge runs.
- With autopilot off, the hook refuses the merge command, and you merge the pull request yourself in GitHub.
- The hook refuses `gh pr merge` in every mode, including sage mode off.
- The model writes the reason line of each prompt, so its words can be different. The table uses the words of a check with the Codex CLI 0.164.0 and a test model.

In the CLI, Codex 0.164.0 gives these choices for such a prompt ([the choice text](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/tui/src/bottom_pane/approval_overlay.rs#L852-L938), [which choices it offers](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/protocol/src/approvals.rs#L377-L410)):

| Choice | What it does |
| --- | --- |
| **Yes, proceed** | Runs this command one time. The next task asks again. |
| **Yes, and don't ask again for commands that start with `<prefix>`** | Runs the command, and adds an allow rule for that prefix to `~/.codex/rules/default.rules` (or `$CODEX_HOME/rules/default.rules` when you set `CODEX_HOME`) ([the file](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/core/src/exec_policy.rs#L877-L879), [the write](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/core/src/exec_policy.rs#L469-L490)). The rule holds in every session: a matching command then runs outside the sandbox with no prompt. Codex shows this choice only when it has a prefix to offer. |
| **No, and tell Codex what to do differently** | Does not run the command. Codex stops its turn and waits for your message. |

Codex 0.164.0 offers no choice for "this session" only for these prompts.

Choose **Yes, proceed** to be asked each time. **Yes, and don't ask again** helps only when its prefix fits the next task too, so read the prefix before you choose. In the pilot on Codex 0.164.0, the proposed prefix held the exact folder and branch of the task (for example `git worktree add -b sage/t1-demo …`), so it fits only that command.

> **Trade-off:** the saved rule lets a later command that starts the same way run with no prompt and outside Codex's sandbox, from any Codex thread, and `git commit` runs the project's own git hooks. The sage hook still applies its push rule and refuses recognized shell merges in every mode.

When a network proxy is on, the prompt shows **Yes, just this once** in place of **Yes, proceed**. The same choice exists for a host: **Yes, and allow this host in the future** saves a rule, so later requests to that host run with no prompt, from any thread ([the network choices](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/tui/src/bottom_pane/approval_overlay.rs#L862-L913)).

To remove a saved rule, delete its line from `~/.codex/rules/default.rules` (or `$CODEX_HOME/rules/default.rules` when you set `CODEX_HOME`), then restart Codex: Codex reads its rules at startup ([Codex: Rules](https://learn.chatgpt.com/docs/agent-configuration/rules)).

The desktop app gets the same choices from Codex, but its docs do not name their text, and sage's desktop checks did not use the app's screens. So it is not checked yet that a child's prompt reaches you there.

**`writable_roots` and the network: not proved.** sage keeps Codex's defaults, and it does not recommend this option: `writable_roots` with the project's `.git` folder, and `network_access = true`. With the worktree inside the project, the pilot's git commands asked for no approval, but the push failed on the scratch remote. sage's task folders are outside the project, and there the pilot failed:

1. `git worktree add -b` failed in the sandbox, but it left the branch.
2. The escalated retry stopped with `a branch named 'sage/t1-demo' already exists`, so no worktree came to exist.
3. Each later step failed, and the sage hook refused the push.

The role texts now cover this retry, but no run tried it with this option. The option also lets agents write git's own files and reach the network with no prompt, so the limits under [The rules in Codex](#the-rules-in-codex) that say to keep network access off lose their stop.

**Not proved yet:**

- An escalated push under a strict sandbox. The pilot's push reached a scratch remote only with `/tmp` writable, and with no escalation. With `/tmp` excluded, the push failed, and no run tried it again with escalation.
- A real push and a real `gh pr create`. No run called a real remote.
- The `git worktree add` retry with no `-b` in Codex. It was checked only with git alone, not in a Codex run.

## The logbook tools

The plugin starts a local MCP server, `sage`, in the desktop app and in the CLI. Its tools write the logbook: one tool for each command of the state tool that the chief uses.

| Tool | Command of the state tool |
| --- | --- |
| `init`, `status` | `init`, `status` |
| `link` | `link --to <folder>`, `link --separate`: [shared logbooks](using-sage.md#shared-logbooks), only after your answer |
| `move` | `move --preview`, `move --plan <plan>`, `move --gate <G>`: [move an existing project](using-sage.md#move-an-existing-project), with `gate` only after your answer |
| `pickup` | `pickup`: take the work of each stopped session and each task with no owning chief in a [shared logbook](using-sage.md#shared-logbooks); every write of a chief does it first |
| `unclaim` | `unclaim <T>`: give up your task, so that the next pick-up of another chief takes it. The tools claim, offer, cancel and accept are gone |
| `preview` | `preview --json <request>` for [a local sample](using-sage.md#try-a-local-sample). In the desktop app or terminal, the chief uses the tool for all three operations. |
| `task_add`, `task_set`, `task_names` | `task add`, `task <T> set`, `task names --file <file>`: `file` is the absolute path of a file with one task id and its name on each line |
| `milestone_propose` | `milestone propose`, `milestone propose <M>`: [a milestone](using-sage.md#waits-and-milestones) and its breakdown gate. A task joins or leaves with `task_set` `milestone=` |
| `release_add`, `milestone_set` | `release add`, `milestone <M> set release=<name>`: [a release](using-sage.md#releases) and the milestones in it. A single task goes in with `task_set` `release=` |
| `config` | `config key=value ...` sets this project's `max_leads` and the project settings below. Cycle counts, other counts and model keys apply to all projects. For [a higher project limit](#raise-the-projects-agent-limit), give `max_agents` alone on the direct owner turn. |
| `config` project settings | The board name and archive (`name=`, `archived=`), start in sage mode (`start=sage-mode` or `start=normal`), lint offer (`lint_offer=never` or `lint_offer=ask`), [commit identity](using-sage.md#the-commit-identity-of-agents) (`commit_email=`, `commit_name=`), [documentation paths](using-sage.md#docs-only-pull-requests) (`docs_paths=`), [wait for a teammate's approval](using-sage.md#wait-for-a-teammates-approval) (`team_review=yes` or `team_review=no`) and [the stable rule](how-it-works.md#the-setting) (`stable=yes` or `stable=no`). |
| `task_adopt` | `task-adopt <T>`: adopt another provider's task and PR from a separate logbook, with fresh destination reviews. In a shared logbook it refuses: use the takeover gate |
| `run_add`, `run_done` | `run add`, `run done` |
| `finding_add`, `finding_triage`, `finding_close`, `finding_move` | `finding add`, `triage`, `close`, `move` |
| `verdict`, `round`, `merge_check`, `log` | `verdict`, `round`, `merge-check`, `log` |
| `lint` | `lint <T> --sha <sha>`: [the lint check](using-sage.md#the-lint-check) on a head, before the merge check. On a repository with no rules, it opens [the lint offer](using-sage.md#the-lint-offer) once |
| `standing`, `standing_add`, `pages` | `standing`, `standing add`, `pages` |
| `worktrees` | `worktrees`, `worktrees prune --yes`: [clean up worktrees](using-sage.md#clean-up-worktrees). Only the chief calls it |
| `gate_add`, `gate_replace`, `gate_answer`, `gate_undo`, `gate_give` | `gate add` (`message`: `--message`), `gate replace`, `gate answer` (`via`: `--via`), `gate undo`, `gate give` |
| `brief` | None: the brief check ([next section](#the-brief-check)) |

- Each tool takes `project`, the absolute path of the project's checkout, and the command's options by their names.
- The tools run the same checks as the commands. A refusal comes back as a tool error with the reason of the command.
- The chief records the logbook, and a lead records its own task. Codex blocks another role agent's call of a tool that writes (for example `verdict`, `gate_answer` or `brief`), and the agent gets one line that says to put it in its report. Codex's own review thread (`/review`, the app's review button) and its approval check count as role agents here.
- A role agent may call `status`, `standing`, `merge_check`, and `pages` without `record`.
- In a [shared logbook](using-sage.md#shared-logbooks), the server finds the chief from the session, and a tool takes no chief field. A lead acts for the chief of its lead run.
- A write on a task of another chief refuses and names the owning chief, as in Claude. A task with no owning chief passes to the next chief that writes, by the pick-up, as in Claude. A moved task that no chief claimed goes only to a chief of its own provider.
- To abandon a task that you unclaimed, call `task_set` with `fields` `{"state": "abandoned"}` alone and `why`, the reason. The task keeps no chief.
- A review or QA `verdict` on a task with a build needs `run`: a done run of the task whose child had the run in its task name (`sage_qa_t12_r40`) and ended with its full report. At that stop, the report check keeps the report in the logbook, and `verdict` refuses a verdict that no kept report backs. A report that `pages` saved backs no verdict, because the chief gives its text.
- Token counts: at the stop of a child that has the run in its task name (also a lead, `sage_lead_t12_r40`), the report check reads the child's own token total from its Codex session record. That is `total_tokens` of the last `token_usage_record` line of the child's own thread, not of its children. `run_done` records it as the run's tokens, and the logbook and the board show it, as for a Claude run.
- Spend: the check also keeps the split of the same line in the run's spend columns (input after its cached part, cached input, cache writes and output with its reasoning), and a count weighted by OpenAI's price ratios (cached input 0.1, output 8, input 1). The board and `stats` keep a Codex run's tokens apart from Claude's weighted tokens, because the two weights are different measures. The weighted count compares Codex runs with each other.
- When the record has no such line, or the check cannot read it, the run's usage is unavailable, with the reason.
- Codex starts the server outside the shell sandbox. Under `workspace-write`, the logbook is not a writable folder of an agent's shell, so only the server writes it.
- Under full access (`danger-full-access`), an agent's shell can write any file, also the logbook, the mode files and Codex's record of your messages. So sage mode gives no guarantee there.
- The plugin approves its own tools, so the logbook writes do not ask you each time. To be asked, set `default_tools_approval_mode = "prompt"` under `[plugins."sage@sage".mcp_servers.sage]` in your Codex config.
- Limit: `logbook repair` has no tool, and the sandbox keeps the logbook closed to the chief's shell. So the Codex chief cannot run either repair.
- When a saved change cannot finish and you have no backup, accept the loss, then run this yourself in a terminal, outside Codex: `node ~/.codex/plugins/cache/sage/sage/<version>/skills/sage/sage.mjs logbook repair --accept-change-loss yes --project <project>`.
- When a table fails the logbook check and you have no copy, accept the loss, then run the line that the refusal prints in the same way: `logbook repair --accept-loss <table> --project <project>`. A repair names no chief, also on a shared logbook.
- To find `<version>`, run `ls ~/.codex/plugins/cache/sage/sage/` and use the current one. When you set `CODEX_HOME`, use that folder in place of `~/.codex`.
- A saved change of a schema that only the deleted Codex native runtime wrote (2 to 6 and 8) cannot finish. It stops the writes of its logbook until this change-loss repair.

### Model keys in Codex

Codex uses the same model keys as Claude Code (`model.<role>`, `model.<role>.<size>` and `model.<role>.risk`), with the same model names and Balanced defaults. `run_add` makes the same choice as in Claude Code, and prints a reasoning effort in place of the model name. Every agent keeps the session's model.

- For example, `run_add` prints `R40 running · qa on T12 · reasoning_effort medium`.
- The chief and the lead give that level to `spawn_agent` as `reasoning_effort`.

| Model name in the key | Reasoning effort in Codex | Balanced defaults that use it |
| --- | --- | --- |
| `opus` | `high` | the PE, the designer, the arena judge, the security review, the implementation and code review of small and large tasks, and the QA of large tasks |
| `sonnet` | `medium` | the UX review, the QA of tiny and small tasks, and the implementation and code review of tiny tasks |
| `haiku` | `low` | none: set a key to `haiku` to give a role a low effort |
| `fable`, `inherit` | none | none |

- A role with no effort gets no `reasoning_effort` field, so it keeps the session's effort. The lead and the investigation roles have no model key, so they get none too.
- The levels follow the strength of the Claude model: the strong model gets a high effort and the light one a medium effort.
- An arena candidate gets the effort of its place in `arena_models`. Codex's default is `inherit,inherit,inherit`, so the candidates get none.
- Codex reads the keys from its own config, in its logbook root (`~/.codex/sage`, or `SAGE_HOME`), also for a shared logbook. To change a key, ask the Codex chief to call `config`, for example `{"model.qa.small": "haiku"}`.
- Codex checks the level against the session's model, and a spawn with a level that the model does not have fails with Codex's own line. In the bundled model catalog of Codex 0.164.0, each v2 model has `low`, `medium` and `high`. A real spawn with a level is not checked yet.
- The run's row in the logbook keeps no model for a Codex run, so the board shows none.

## Design roles and acceptance

The public `role.mjs pe` and `role.mjs designer` helpers use the shared role contracts. PE changes nothing.

The designer writes the scoped design page, in the [design format](using-sage.md#a-design-page), and its screenshots in its assigned artifact paths in the task's pages folder. Outside an arena it needs no branch; an arena candidate also gets its own branch and worktree. Both roles keep their existing read access and configuration, logbook, spawn and message restrictions.

The chief follows designer → PE → the owner's answer on the design → build. A design waits for your approval when it changes what you see or data that you keep; an internal shape goes ahead as recommended when you do not answer.

The chief records existing prototype files in the task’s pages folder and saves each complete report. Report text alone creates a report file, not a prototype.

The trusted start and stop hooks retain the matching direct child’s exact report, with an optional SHA. Retention grants no verdict or design approval. Preserve `blocked`, `question` and PE `CHANGE` outcomes.

Ordinary open design gates do not generally prevent merge in code. When a design waits for approval, the chief must obtain the owner’s actual design approval before dependent implementation. Missing-review and milestone-wait checks remain unchanged.

Generated-package tests use labelled synthetic artifacts and hook events. Installed acceptance still needs the reviewed package, updated hook trust, both role texts, actual child runs, permission refusals, report retention and the saved prototype.

T1069 completed a real desktop task with a lead and its implementation and review team; the owner merged [PR #557](https://github.com/erickb336/sage-stack/pull/557). The [role guide](../../packages/sage-codex/skills/sage/references/roles.md#before-installed-acceptance) separates that evidence from synthetic tests and the remaining live acceptance gaps.

PE, designer and arena acceptance still need actual runs and their saved artifacts. An arena runs from [the arena steps](../../packages/sage-codex/skills/sage/references/arena.md); its synthetic test does not prove installed execution. See the [design procedure](../../packages/sage-codex/skills/sage/references/workflow.md#design-before-build).

## Task adoption

Task adoption works only between two separate logbooks. In a [shared logbook](using-sage.md#shared-logbooks), `task_adopt` refuses and changes nothing, because the other provider's tasks are in that logbook already. There, the work of a stopped session passes on by the pick-up.

A chief takes a task of another, live chief only through your answer to a takeover gate: the chief calls `gate_replace`.

With separate logbooks, ask the chief to take over an existing task and its PR when you change providers. Use the normal Codex app or CLI with the Sage plugin. The chief frames a destination task, then calls `task_adopt` before it starts new work.

Example tool arguments, with sample paths and task numbers:

```json
{
  "project": "/path/to/project",
  "task": "T42",
  "source-logbook": "/path/to/source-provider/sage/project-key",
  "source-provider": "claude",
  "source-task": "T536",
  "pr": "362",
  "branch": "sage/t536-existing-work"
}
```

The shared state CLI also accepts this command. Replace each sample path and identity before use:

```sh
node <installed-sage-script> task-adopt T42 --project /path/to/project --source-logbook /path/to/source-provider/sage/project-key --source-provider claude --source-task T536 --pr 362 --branch sage/t536-existing-work
```

| Rule | Result |
| --- | --- |
| The source belongs to the same project, in another provider root | Sage reads it without a lock or a write. A busy or changed source refuses adoption. |
| The PR and branch match the source task | Sage checks the live PR head with the existing read-only PR helper. The branch must name the original task. An empty source branch field is allowed. |
| The destination is framed or briefed, with no findings or verdicts | Sage records the original provider label, task number, logbook path, project, PR, branch, round count and source-task digest. Only ended blocked or failed runs may already exist; they never count as clean proof. |
| Another task claims the PR or branch by a record: its PR history, its recorded branch or a run on that branch | Sage refuses adoption. Shared source work needs an explicit task mapping from the owner first. A branch name that only looks like another task's number is no claim, because provider task numbers overlap. |
| The source spent repair rounds | The destination retains at least that count. Adoption grants no extra repair allowance. Four spent rounds still need the owner's decision before another repair. |
| The source required reviews or had risk flags | The destination keeps those requirements and the source's configured cycle minimum. Merge checks require the larger of that saved minimum and the current destination requirement. |
| The source had clean verdicts | They stay in the source. Fresh destination runs must supply every required verdict on the final SHA. |
| The same adoption is retried | Sage returns the existing record without changing the current task state, round count, saved cycle minimum or proof. A different identity refuses. |

The adopted PR and branch stay bound to the destination task. Normal task state changes, runs, reviews and merge checks then use that branch.

An unrelated destination task with the same number owns an adopted branch only by a record, so the merge check does not ask for it on the PR. Ordinary tasks keep their existing branch-name rules.

The source provider name is a label supplied by the chief; the logbook path and project identify the actual source. This command does not install a plugin, change a PR, merge code, or copy source findings and verdicts.

## The brief check

In Codex, a hook cannot read a spawn message: with a real model, Codex sends it encrypted. So the chief checks each brief with a tool before the spawn, and the hooks read what the tool keeps.

Each checked brief gives the recorded role, task and run, plus the exact installed role command with inspected absolute paths. The agent runs it as its first task-specific tool action and checks successful exit, the expected role, principles, final report contract and visible completeness.

A lead also reads the principle and reference files that its role names. Follow the shared [canonical first-read procedure](../../packages/sage-codex/skills/sage/references/roles.md#canonical-first-read) for every chief, helper and arena dispatch.

The canonical role command stays one complete read. Other required documents may use [preplanned consecutive sections](../../packages/sage-codex/skills/sage/references/roles.md#long-required-documents). The brief gives exact native `sed` print ranges and output budgets.

Each range has its own call; complete coverage, the final line and matching before/after fingerprints are required. A missing or truncated section, a changed file or a refusal stops the affected run.

This adds no reader and changes no write restriction. The procedure uses native shell reads in both Codex front ends; source checks do not prove installed desktop or terminal CLI delivery.

The spawn still includes the whole unchanged role output. Canonical wording corrects copied role drift only; it grants no authority and changes no scope, standing orders, permissions or higher-priority instructions.

A failed or visibly incomplete read stops only that agent. Correct the cause, then start a fresh run with a checked brief; do not fall back automatically.

Bounded desktop PE and lead-to-QA pilots exercised this procedure with retained reports that matched. They do not establish CLI acceptance, replacement of copied text, universal delivery or detection of silent omissions. The procedure adds no hook, parser or receipt and changes no renderer.

1. Before each spawn, the chief calls `brief` with the task name (for example `sage_implementer_t12_r40`: the role, the task and the run id) and the whole brief. The tool names each missing field of `GOAL` to `STANDING`, by the same field list as Claude Code. It keeps the brief in the logbook (`briefs/<task name>.json`).
2. The chief fixes the missing fields and calls `brief` again, until the tool says `checked: all 10 fields`. Then it spawns the agent.
3. When the agent starts (`SubagentStart`), the hook gives it a note: the project's standing orders, the `FORBIDDEN` field of its checked brief, and the brief. With no checked brief on record, the note says `sage: no checked brief for this task.`
4. After the spawn (`PostToolUse`), when no checked brief is on record for that task name, the chief gets one warning that names the missing fields and says to run the brief check. In sage mode the gate refuses such a spawn first, so the warning comes only outside sage mode.

The gate holds the check before the spawn (T950). The spawn message is encrypted, but its task name is plain text:

- A spawn whose task name starts with `sage_` starts only when `brief` checked that exact task name, with its run id, in the last 30 minutes. This holds for the chief's spawn in sage mode, and for a lead's spawn in every mode. Otherwise the gate refuses it with one line that says to run `brief`, then spawn again.
- A spawn whose task name starts with `sage_` but is not a sage task name gets one line that says that the name is malformed.
- The chief's spawn of a lead (`sage_lead_t<n>_r<k>`) starts only while that lead run runs and its task can move. Otherwise the gate refuses it with one line that says to add the lead run with `run_add`.
- A spawn whose task name does not start with `sage_` is not sage's, and the gate does not judge it.

The check counts for 30 minutes, not for one spawn, because Codex can refuse a spawn after the gate (its thread limit), and the steps then spawn again with the same task name. The check is in the brief's record in the logbook. A record that an agent forges, for example from a script, is a documented limit (standing order 70): the gate refuses a plain shell write into the logbook, and the sandbox and the reviews guard the rest.

No hook changes the spawn message. The hooks find the record in the logbook of the `project` that `brief` got in this session for that task name, so the session's folder can be outside the project. With no such check in the session, they look in the logbook of the folder that Codex runs in.

## The rules in Codex

The hook `hooks/gate-hook.mjs` holds these rules. Codex runs it before each shell command, each `apply_patch` edit, each `spawn_agent` and `resume_agent`, each message to another thread (`send_input`, and `send_message` and `followup_task` in any namespace), and each call of a sage logbook tool (`PreToolUse`), and before it shows an approval prompt for a shell command (`PermissionRequest`).

In code mode, the model writes JavaScript for Codex's `exec` tool, and the code calls the other tools, for example `tools.exec_command({ cmd: "git push origin sage/t1" })`. Codex runs no hook for the `exec` call itself, but it runs the hook for each tool call inside the code, with the same name and input as a direct call: a shell command comes as `Bash` with its command, and an edit as `apply_patch`. So each rule below also holds inside code mode: this comes from Codex's source (0.164.0), and step 3 of the [gate check](#check-that-the-sage-gate-runs) checks it in a real session.

| Rule | When | What you see |
| --- | --- | --- |
| A merge runs only through sage's merge command, in its one exact form, from the main thread, with autopilot on and a passing merge check for that head commit ([Autopilot in Codex](#autopilot-in-codex)) | Every mode, every thread | Codex blocks `gh pr merge` and any other form of the merge command, and the chief gets one line with the reason. An admitted merge runs with no approval prompt for its escalation; Codex can still ask once for network access to `api.github.com`. With autopilot off, the chief prepares the PR link, exact head and evidence for you to merge in GitHub |
| A push takes the one push form of Claude Code: `git push [-u] <remote> <branch>`, to a remote of the checkout with any name, with the literal name of the task's branch, never a force-push, never to the default branch (main, master, or the branch that GitHub names; when that read fails, it refuses), and never from a checkout on the default branch. Each push that the hook reads, also inside another command, takes this form, and other commands beside it run; `git subtree push`, `gh repo sync` and `gh repo edit --default-branch` are refused too. A push is refused while `push.default` is `upstream` or `tracking`, or the remote has a `remote.<remote>.push` setting, unless it names the branch on both sides (`<branch>:refs/heads/<branch>`); so is a push that recurses into submodules (`push.recurseSubmodules` set to `on-demand` or `only`, `submodule.recurse` on, or such a `--recurse-submodules` flag), unless it has `--recurse-submodules=no`. A git setting that sends a push to another repository, a git alias and a GitHub API write are limits below (T909) | sage mode, every thread | Codex blocks any other push, with one line that gives the reason and the form |
| The chief changes no project files | sage mode, the main thread | Codex blocks the chief's `apply_patch` edit outside its scratch places (the temp folder and the sage worktrees folder, outside the project; core's one path check, as for the shell and the Claude file tools, T1240) and its shell commands that write a file (core's write forms, as for a reviewer, also Codex's own `apply_patch` program), with one line, as the Claude hook does. A redirection, or a gh clone or download, into the temp folder, outside the project, runs, and so do git, gh, the sage tools and reads; `tee`, `cp` and the other forms are refused also there. The chief briefs an implementer, and agents edit as before |
| A reviewer or QA changes no files | sage mode, a role agent whose task name names that role, and every agent under it; also Codex's own review thread and approval check | Codex blocks its `apply_patch` edit outside its scratch places (the temp folder, the logbook's run scratch folder `~/sage-worktrees/<logbook>/scratch` and, for the investigate agent, its task's pages folder, outside the project: core's one file rule, as for the Claude file tools, T1499), Codex's own `apply_patch` program from the shell, its shell commands that write into a protected place (the project's checkouts, the sage worktrees folder, the logbook, the agent config folders, `~/.ssh`, the git settings `~/.gitconfig` and `~/.config/git`, and the shell start files: core's one rule, as in Claude Code, T1485), and git that changes a checkout there (`git checkout`, `reset`, `commit`, `branch -D` and the like), with one line: the agent reports a finding instead. It still reads files and runs the checks, and a shell command whose target the hook cannot tell runs (T1485; Codex has no stop check for it yet). A redirection into the temp folder or the run scratch folder, outside the project, runs, and so does git in a worktree there (`git worktree add --detach /tmp/<run>/head <sha>`), as in Claude Code (T936). The same rule holds the PE and the lead: a lead starts an implementer of its task to make a change |
| A name that starts with `sage_` but is not a sage task name counts as a read-only role | sage mode | Codex blocks its edits and shell writes, with one line that names the task name form |
| Only a lead has sage agents under it | sage mode, an agent with a sage name above it that is not a lead's (a bad chain of agent names) | Codex blocks its edits and shell writes, with one line that names the agent above it. Under a good chain, the last sage name decides: an implementer under a lead edits, and a reviewer or QA under a lead does not |
| The chief and a lead record the logbook | Every mode, every agent that is not the chief, also Codex's own review thread and approval check. The exception is a lead, which records its own task with the sage tools | Codex blocks the agent's call of a logbook tool that writes, also `gate_answer` and `brief`, and its shell run of the state tool's write commands or of the `sage` MCP server, with one line: the agent puts it in its report. The read forms of the state tool run, from the shell and as sage tools: `help`, `status`, `logbook`, `standing [--all]`, `config`, `task <T>`, `log <T>`, `finding show <T> <key>`, `pages <T>`, `merge-check --sha <sha>`, `board <T> --view task`, `stats [--task <T>]`, `worktrees`, `storage [plan]`, `prior-art [<topic>]`, `sandbox [entries]`, `trial list`, `scorecard` and `stable` (one table in core lists them, the same for Claude Code), and so does a `node` script that only has the tool's path as data (`node scripts/lint.mjs <tool>`). The hook tells the chief from the other threads by Codex's record of the thread: Codex's review thread runs in the chief's session and has no agent id, but its record names a review source |
| A role agent starts no agents | Every mode, a role agent whose task name starts with `sage_`, every agent under it, and Codex's own review thread and approval check | Codex blocks its `spawn_agent` and its `resume_agent` (multi-agent v1), with one line. An agent whose record the hook cannot read is blocked too. The exception is a lead (`sage_lead_t<n>_r<k>`, with only leads above it): it starts `sage_<role>_t<n>_r<k>` for its own task number, where the role is implementer, code_reviewer, security_reviewer, ux_reviewer or qa. A lead restarts no agent: its refusal of `resume_agent` says to start a new agent on a new run |
| A sage agent starts only with its checked brief, and a lead only on its running lead run (T950) | The chief's spawn in sage mode; a lead's spawn in every mode. Only a task name that starts with `sage_` | Codex blocks the spawn when `brief` did not check that exact task name in the last 30 minutes, and the chief's spawn of a lead whose lead run does not run, with one line that names `brief` or `run_add` ([The brief check](#the-brief-check)) |
| No agent runs Codex from the shell | Every mode, every thread, also the main thread | Codex blocks every run of Codex except `codex --version`, `codex -V`, `codex --help` and `codex -h`, by its name (`codex`, `codex.js` as `node`'s script, or `@openai/codex` from `npx`), with one line: a new session runs outside the hooks of this session, and Codex records the prompt of `codex resume`, `codex fork` or `codex queue` as your typed message, also `autopilot on`. The other programs of Codex's package (for example the `rg` that Codex puts first on the shell's PATH) run. A command that the hook cannot read and that names codex is blocked when it names `resume`, `fork` or `queue` |
| No thread sends a message to the session's main thread | Every mode, every thread, also the chief | Codex blocks `send_message` and `followup_task` when their `target` is the main thread, and `send_input` when its `target` or `id` is: the session's id in any spelling that Codex reads (any letter case, with or without hyphens, braces or `urn:uuid:`), or the path `/root`. A `send_message` or `followup_task` with no text target is blocked too. Codex counts such a message as your own typed message, so `autopilot on` in it would turn autopilot on. Only the target counts, not the message text, and a message to any other agent runs, from every thread, also from a reviewer or a lead (T1499) |
| No thread uses multi-agent v1's `send_input` | sage mode, every thread, also the chief | Codex blocks it, with one line: sage sends with multi-agent v2 |
| In sage mode, an agent runs only the gh commands of an agent, as in Claude Code | sage mode, every agent (not the chief) | An agent runs only `gh pr` (`create`, `view`, `comment`, `edit`, `checks`, `diff`, `list`, `status`), `gh issue` (`view`, `list`), `gh run` (`view`, `list`, `watch`), `gh repo view`, and `gh api` with GET (core's one list, T909). Codex blocks any other gh command of an agent, with one line that names it. The chief's gh meets the merge and push rules only. The rule reads gh's own words: gh from a variable, behind a wrapper that the hook does not know, an alias, an extension and a setting before gh are limits below |
| An agent runs no `git stash` and signals no real process, as in Claude Code | Every mode, a role agent whose task name starts with `sage_`, every agent under it, and Codex's own review thread and approval check; in sage mode, every agent. Never the chief | Codex blocks `git stash` in any form, and `kill`, `pkill`, `killall`, `launchctl` and the other process programs that signal or control a process (`lsof`, `pgrep` and `ps` only look, so they run, T1210), with one line: every worktree of a repo shares one stash list, and a process program can stop your own programs. A process program runs only as a fake in the temp folder, by its path or first on PATH (core's one rule, T931) |
| An agent runs a `claude plugin` command only with a scratch home, as in Claude Code (T1446) | Every mode, a role agent whose task name starts with `sage_`, every agent under it, and Codex's own review thread and approval check; in sage mode, every agent. Never the chief | Codex blocks `claude plugin ...` unless the same command sets `HOME` to a literal folder under the temp folder, outside your home and the project, with `CLAUDE_CONFIG_DIR` there too (or unset, so that it falls under that `HOME`), with one line that names the fix. Your installed plugins and marketplace clones stay as you set them (core's one rule). A `codex plugin` command stays blocked by the row above on running Codex from the shell |
| No one reads the board config, as in Claude Code | Every mode, every thread, also the chief | Codex blocks a shell command or a patch that names `~/.config/sage-board` or its `board.json`, or that searches, copies or moves a folder above it (`grep -r`, `cp -R`), with one line. Only the board command names its config, after `--config` (core's one rule, T229, T931) |
| sage works only while its gate runs | Every mode, every thread | For each sage logbook call that it lets through, the hook saves a proof by the call's id. The sage logbook server serves no call without that proof, and the chief gets one line that starts with "sage's gate is not running" and names the `hooks install` command. So when Codex runs no sage hook, for example before you install or trust sage's hooks, sage records nothing |
| No one writes Codex's config file, its hooks file, sage's launcher or the sage plugin's folder from the shell | Every mode, every thread | Codex blocks the shell write that names `config.toml` or `hooks.json` in the Codex home, the `sage-hooks` folder there, or the installed sage plugin's folder, by a literal path, also from `~`, with one line. sage's entries and their trust records are in those files. A read runs |
| A `js` call of the desktop app's REPL (`node_repl`, `cua_repl`) is allowed | Every mode, every thread | No sage rule applies: the call runs, so the chief keeps its browser previews. See the limits below |
| No one changes files under a `.codex` folder of the project | Every mode, every thread | Codex blocks the `apply_patch` edit, or the shell write that names the folder. Codex reads project settings from that folder, so you make such changes yourself. Only the path from the project folder down counts, so a project under `~/.codex/worktrees` edits as usual |
| No shell command or patch writes into the Codex sage folder or the shared root, and no shell command removes or moves a folder that holds one | Every mode, every thread | Codex blocks the command or the patch, with one line that names the word or the path; the logbook tools change the logbook (the sage folder holds the logbook and the mode files, and the shared root the shared logbooks). The hook reads a command as Claude Code does (core's `logbookWrite`, T903, T909): the literal path of a written word as written, not through a link, after a `cd` and from `~`, `rm`, `mv` or `rsync --delete` of a folder above a root (`rm -rf ~/..`), and `chmod`, `chown`, `chgrp` or `chflags` with `-R` that names a root or a path in one (`chmod -R 000 ~/.codex/sage`). A read runs, and so do `rm` of a link to a root, a `find -delete` or `chmod -R` that names no root and no path in one (`chmod -R u+w ~`), and a logbook file's name in another folder (`../tasks.tsv`) |
| One shell command that writes a file and runs tests | Allowed | In the desktop app, Codex refuses a single shell command that both writes a file and runs tests (a documented limit). Agents write with the patch tool and run the tests in a separate command |

The agent's gh list does not authorize a merge: the separate merge rule refuses `gh pr merge` in every mode and thread.

For every other approval, the hook does not decide, so Codex shows its own prompt. When the hook cannot read a tool call, it blocks the call and says so in one line. When it cannot read an approval request, Codex shows its own prompt.

If an agent says that the hook could not read Codex's record of its thread, start a new session in the project folder. If it happens again, report it with your Codex version.

The hook reads sage mode from the mode file of the session (in `SAGE_HOME`, or `CODEX_HOME/sage`, under `.hooks/codex/`), with the same reader as the mode hook: a damaged file is off. Autopilot counts only when the mode file and your own typed messages in Codex's record of the session both turn it on, so an agent that writes a mode file unlocks no merge.

Startup and resume turn autopilot off before the chief starts; a failed reset gives a warning line. A merge does not depend on that reset: after each start, autopilot needs your on phrase again. The merge check needs `gh`, logged in, and the logbook's verdicts for the exact head commit, as in Claude Code.

Limits:

- The hooks guard ordinary commands against honest mistakes (standing order 70, T909): the hook reads a shell command's programs and the literal paths in their words, as the shell reads them, so `~` and a path from the command's folder count (T903, as in Claude Code). A path from a variable (`$HOME`, `$CODEX_HOME`, `$SAGE_HOME`), a pattern after its literal part, a quote inside a name, a path through a link and a script are documented limits. Codex's own sandbox keeps `.codex` and the Codex home read-only in the workspace-write mode.
- An agent's fake process program (`kill`, `pkill`, `launchctl`) passes only from a folder under the temp folder: `/tmp`, or the folder that `TMPDIR` names. A fake in any other folder is refused, as in Claude Code (T931). So a QA harness keeps its fake `gh` outside `/tmp` (standing order 57), because the merge check takes the sandbox's folders off `PATH`, and it keeps its fake process programs in the temp folder.
- In sage mode, an agent's gh from a variable, behind a wrapper that the hook does not know, or by an alias or an extension, and a setting that makes gh run another program (a pager, an editor, a browser) or read another config folder, are not blocked. A merge or a branch write through GitHub's API (`gh api`, `curl`) is not blocked either: GitHub's protection of main is the guard.
- A git setting that sends a push to another repository (`url.<base>.insteadOf` or `pushInsteadOf`), a git alias, a git hook and a write under a `.git` folder are not blocked. A patch into a `.git` folder still meets the patch's checkout rule.
- An agent can still run Codex in these forms, which the hook does not read:
  - text or a script piped into a shell or an interpreter (`echo codex exec hi | sh`, `| bash -s`, `| node -`);
  - a copy of codex or a link to it by another name (`cp <codex> c && ./c exec hi`), or a program from a variable or a substitution;
  - a script file that names codex inside it, or text that hides the word codex (for example in base64).
- An agent can still run the state tool's write commands from `node -e` code, from standard input (`node -`, or the tool piped into `node`), after a `node` option with a value (`node --stack-size 4000 <tool>`), as a module to load first (`--import`, `-r`), or from a copied script; any `node` script that loads sage's core can write the logbook too. The hook blocks the tool only as `node`'s first plain word, or when it runs as a program.
- For these forms, Codex's sandbox is the stop. In workspace-write, network access is off for the session, so a new Codex session cannot reach its model, and the Codex home and the logbook are read-only. Keep network access off, and keep the workspace-write mode.
- The [sage profile](#turn-on-the-sandbox) has the network on, by your choice (standing order 89). There the Codex home and the logbook stay read-only, but a new Codex session that such a form starts can reach its model.
- The send rules read the multi-agent v2 tools in any namespace, by the end of their name (`send_message`, `followup_task`). So another tool whose name ends so, other than an MCP tool, gets the same rule: no message to the main thread. sage's own dispatch uses `collaboration`, so with another namespace in your Codex config it does not work.
- In `codex exec --ephemeral`, Codex's review thread has no record, and its hook events carry no field that tells it from the main thread, so the hook reads it as the chief.
- The merge command pins the reviewed head commit (`--match-head-commit`), and the merge check reads the verdicts of that commit. When you merge in GitHub, check that the PR head still matches the reviewed head: a new head needs fresh CI and cycles.
- A reviewer's or QA's shell write is blocked only when the hook can name its target in a protected place (T1485): a redirection, each write program (`tee`, `cp`, `mv`, `rm`, `ln`, `install`, `dd of=`, `sed -i`, `perl -i`, `tar -x`, `unzip`, `patch`, `find -delete`, `curl -O`, `wget`, `scp`, `sqlite3` and the others) and a `bash -c` text with such a target, and git that changes a checkout there (T936). A command whose target the hook cannot tell runs: code in `node -e`, a script file that `node` or `python` runs, `make`, or a path that starts with a variable. Codex has no stop check yet, so the review checks the branch.
- An agent's message to another agent runs (T1499), also a reviewer's message to the implementer and a lead's message to a helper. In Claude Code, an agent sends only to the main session. The briefs and role texts tell a reviewer to report and a lead to start a new run, and each verdict holds only for the head commit that the review read.
- A reviewer's git command in a worktree in the temp folder runs, and that worktree shares the project's branches and settings. The reviewer's brief and role text tell it to change no files.
- A reviewer's commit through these forms can also be pushed to the task's branch. Read the branch's commits before a merge, or keep autopilot off for such a task.
- The chief's shell write is blocked only in the plain write forms, without the git forms of a reviewer: the chief's git runs (T960), and in its scratch places (the temp folder and the sage worktrees folder with its pages folders) a redirection, `rm`, `rmdir`, `touch`, `tee`, `cp` and `mv` run, as in Claude Code (T807), except into a git work tree there or on a folder that holds one: the chief removes a worktree with `git worktree remove` (F-T807-1). A write through a script file, a variable or a wrapper that the hook does not know is not blocked (standing order 70). The chief's text tells it to brief an implementer.
- gh's own words are not programs, so `gh api -X PATCH` writes no file. These gh commands write files, so they count as write forms, for the chief and for a reviewer (F-T948-1, F-T948-5):
  - `gh repo clone` and `gh gist clone` write the folder that they name, or a folder named after the repository, and so do `gh repo fork --clone` and `gh repo create --clone` (T936). `gh run download` and `gh release download` write into the folder of `-D`, the file of `-O`, or the command's folder, also after gh's `-R <repo>`; `gh attestation download` writes into the command's folder.
  - `gh codespace cp` writes a local destination. Into the temp folder, outside the project, these commands run, as a redirection does.
  - `gh extension install`, `upgrade`, `remove` and `create` change gh's extensions or make a folder, so they count in every folder.
  - `gh pr checkout` runs. It changes the work tree as `git checkout` does, and git's commands run for the chief, because it makes worktrees and branches with them.
- In sage mode, a push goes only to a remote whose URL names `github.com` (or `ssh.github.com`), in the https, ssh or `user@host:owner/name` form, because the hook asks GitHub for the default branch. A remote that uses an ssh host alias from `~/.ssh/config` (such as `github-work:owner/name`) is refused: give the remote its github.com URL. A push also needs `gh` logged in.
- Codex 0.164.0 runs no hook for text that an agent types into a shell that still runs (`write_stdin`, for example after `zsh -i`). That text passes every sage rule, also a push or a merge. Autopilot off does not stop such a merge.
- In workspace-write, the sandbox keeps this text off the network and keeps the logbook and the sessions folder closed. Keep network access off for the session (`[sandbox_workspace_write] network_access = false`, the default). When Codex asks to run an interactive shell (for example `zsh -i`) outside the sandbox, refuse.
- The [sage profile](#turn-on-the-sandbox) has the network on, by your choice (standing order 89). There the sandbox keeps only the logbook and the sessions folder closed to this text, not the network.
- Codex runs a sage hook only when your trust record matches its entry. When the record does not match, for example after you edit an entry or `hooks install` changes one, Codex runs the tool call with no hook and no warning; the proof check then refuses every sage logbook tool, so sage does no work until you trust the hooks again. When a hook fails or times out, Codex runs the tool call too, and it shows a Failed line for the hook.
- When sage's hooks do not load, or give no answer in four fifths of their timeout, the launcher refuses a shell merge or push itself, and lets every other call run. Each GitHub read, git read and logbook wait of the hook stops at that same deadline (24 s of Codex's 30 s), and a read that runs out refuses the push or the merge ([The merge check and the hook's time limit](using-sage.md#the-merge-check-and-the-hooks-time-limit)). When a hook blocks the launcher's process in another call that waits with no timeout of its own, the launcher cannot answer either, and Codex runs the call.
- An update of sage runs with no new review: Codex trusts the entries, and the launcher runs the code of the version that Codex uses. This is the same as in Claude Code, by the owner's choice (T957).
- sage finds its entries in your hooks file by their command text. An entry that you or another tool writes with the same text counts as sage's: `hooks install` replaces it, and `hooks uninstall` removes it. sage does not guard against such an entry.
- When the installed sage cannot load its hooks (a broken install, or a newest version folder with no `hooks/dispatch.mjs`, such as an empty one), the launcher refuses only a shell command whose text names a merge or a push (also a `gh api` merge or ref write), and lets every other call run, so that a new install can repair it. It does not run an older version's hooks in place of the version that Codex uses.
- A `js` call or a command that runs outside the sandbox can still change Codex's config file or the sage plugin's folder, and so turn the gate off. The proof check then finds it at the next sage logbook call. Do the [gate check](#check-that-the-sage-gate-runs) when a sage rule seems not to run.
- In sage mode, every tool other than sage's own runs with no sage rule, by your choice: app tools, MCP tools of other servers, and dynamic tools. For example, the Sites publish tool publishes a page with no sage check. The rules above cover only shell commands, `apply_patch`, agent starts, messages to other threads and the sage logbook tools.
- A `js` call of the desktop app's REPL can run shell commands that no sage hook sees; sage mode allows it so the chief keeps its browser previews. The REPL runs the code in its own Node process, so a push, a merge or a file change in that code passes every sage rule. The `exec` tool of code mode is different: each tool call inside its code reaches the sage hook.
- Under full access (`danger-full-access`), sage mode gives no guarantee: an agent can write any file, also the mode files, the logbook and Codex's record of your messages.
- sage on Codex needs a multi-agent v2 model for the chief and each child. On a v1 model, sage cannot name a child or keep its report, so no review reaches a merge, and a lead cannot start helpers.
  - On a v1 session, the chief starts no agents and tells you to start a new session on a v2 model. Codex's model catalog sets the version at a thread's first turn.
  - In Codex 0.164.0's bundled catalog, the `gpt-6-sol` models are v2, and `gpt-5.6-luna` and `gpt-5.5` are not.
  - Do not switch the model during a run: a child gets the collaboration tools only when its own model is v2. A lead with no spawn tools reports it, and the chief stops and tells you the same fix.
- A child's report starts no turn in Codex. So the chief and a lead do not end their turn while a child runs: they wait with `wait_agent`.
  - If the chief stops all the same, its last line says so. Send any message, and one more if the report has not come.
- The default depends on your Codex version. For example, the chief, a lead and 2 helpers fill 4 threads. A third helper then fails with `collab spawn failed: agent thread limit reached`.
  - A finished or interrupted agent frees its thread, and the agent then tries again with the same name.
  - Codex counts threads in one session. The project's `max_agents` cap counts active runs across all sessions of both providers. If you reach the thread limit, follow the [startup advice](#what-you-need).
  - When a run ends, the state tool admits the oldest queued run. Codex's hooks cannot wake an idle chief, so the chief gets the notice on its next turn. If the agent does not start within 10 minutes of admission, the run fails.
- The reviewer's limits above hold for a lead too: its shell write is blocked only in the plain forms. A lead sends the branch and opens the pull request from the shell, under the same push and `gh` rules as the chief, and it never merges. It starts no lead, PE, designer or arena judge.
- A lead records every finding of a helper's report. In Claude and in Codex, the state tool refuses the lead's next run of that role, its run done of that run, its state move and its round while a medium or high finding of a kept report has no row with the run (the gap rule), and it refuses a review or QA verdict that such a report backs.
- The chief's own `resume_agent` is not blocked. The chief's text says to start a fresh agent.

## Inactive trigger observation

sage no longer has the inactive turn-trigger observer or its sample command. No hook or manifest ran them, so T732 removed them. Older pull requests link here.

## Known limits in Codex

These are the differences from Claude Code that stay in sage 1.0, by the owner's choice. Each row gives the limit, what you see and what to do, and [Why each limit stays](#why-each-limit-stays) gives the reasons. The security limits of the hooks are in [The rules in Codex](#the-rules-in-codex).

| Limit | What you see | What to do |
| --- | --- | --- |
| **One model for all agents** | Every agent runs on the session's model. Only its reasoning effort changes with its role and size ([Model keys in Codex](#model-keys-in-codex)). | Choose a multi-agent v2 model for the session. Do not change it during a run. |

### Why each limit stays

- **One model for all agents:** the model keys hold Claude's model names, and sage never gives a Claude name to Codex. Codex's model list changes with each release, so sage gives no Codex model name either. A spawn that names no model keeps the session's v2 model, so the v2 rule cannot break.
