# Turn on the sandbox

The sandbox of Claude Code and of Codex is a boundary of the operating system around each command that an agent runs. With it on, a command writes only in the folders that you allow, also when sage's hook cannot read the command. You set it once in your own settings, with the steps below.

To check it, ask the chief "is the sandbox on?". The chief runs `sage sandbox`, which prints one line for Claude Code and one for Codex, and changes nothing.

## Claude Code

Claude Code's sandbox is a boundary of the operating system around each Bash command of a session and of its agents. Inside it, a command writes only in the folders that the sandbox allows, also when the hook cannot read the command.

A plugin cannot turn it on: you set it in your settings file, and the agents of the session get the same sandbox ([Claude Code: Sandboxing](https://code.claude.com/docs/en/sandboxing.md)). For Codex, see [Codex](#codex).

sage reads your settings and tells you the state of the sandbox. The [four hard rules](how-it-works.md#the-four-hard-rules) hold also with the sandbox on.

### What the Claude sandbox breaks today

Keep the sandbox off in Claude Code for now. Until sage solves the worktree limit, sage builds do not run in Claude Code with the sandbox on. These failures were measured on 2026-12-19, on macOS:

| What fails | Why |
| --- | --- |
| An agent's `git worktree add` | The sandbox keeps `.git/config` and `.git/worktrees` read-only. The `-b` form stops with `could not lock config file .git/config: Operation not permitted` (exit 255). The plain form stops with `could not create directory of '.git/worktrees/<name>': Operation not permitted` (exit 128). |
| A commit in a task worktree | git cannot make `.git/worktrees/<name>/index.lock`. |
| `wait.mjs --ci` | It starts `gh` inside the sandbox. The sandbox's proxy gives `tls: failed to verify certificate: x509: OSStatus -26276`, so CI reads as unknown. A bare `gh` command runs outside the sandbox and works. |
| Local ports and Docker | A server on a local port needs `sandbox.network.allowLocalBinding`, and a Docker socket needs `sandbox.network.allowUnixSockets`. The Docker socket lets a command out of the sandbox, so `sage sandbox` reads each key as `on, but may run unsandboxed`. |
| Builds that write outside the project, such as Xcode's DerivedData folder and the npm cache | A command writes only in the project, the temp folders and the folders of `allowWrite`. |

Codex's sandbox profile in this guide lets a command write `.git`, so sage builds work there.

While the sandbox is on, the `sage sandbox` line says `sage builds blocked: .git/config and .git/worktrees are read-only`. When the sandbox refuses a write to the logbook, the state tool prints one line with the command form that runs outside the sandbox. When `gh` fails on a certificate, the CI wait names the sandbox as a possible cause.

To turn the sandbox off again, run `/sandbox` in Claude Code, or set `"enabled": false` in the `sandbox` block of your settings file (**To undo it**, below). Then start a new session.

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

3. Replace the 3 lines of `excludedCommands` and the `denyWrite` list with the lines that `sage sandbox entries` prints: ask the chief "what are the sandbox entries?". The two `node` lines name the sage plugin's folder in full, with its version, because Claude Code compares the text of a command as written. For a place that is a link, or under a linked folder such as `~/.config`, and for each link directly inside a place, such as a linked `~/.claude/settings.json`, the `denyWrite` list also names each link on the way and the end (or its first missing part), each in its real folder, because the operating system checks a write there.

   When no line can be right, `sage sandbox entries` leaves it out and says why:
   - The path of the plugin's folder has a space or a special character.
   - A place, or a link directly inside it, is or leads to the home folder or a folder above it.
4. Start a new session in the project's folder.
5. Check it: ask the chief "is the sandbox on?", and the chief runs `sage sandbox`. In Terminal, in the project's folder, you can also run `node <the sage plugin's folder>/skills/sage/sage.mjs sandbox`. The Claude Code line must say `on, fails closed` and `missing: none`: the line names each `denyWrite` line that your list misses, each place that can have no line, and each folder that sage cannot read.
6. Prove it: ask the chief "prove the sandbox" ([The probe](#the-probe)). The result must start with `Sandbox live:`. Each other result starts with `Not` and gives the next step.
7. After each sage update, do step 3 again: the plugin's folder name changes with the version. Until you do, the Claude Code line says `on, but may run unsandboxed` and names the two `node` lines as missing, with `run sage sandbox entries again`.

What each line does:

| Line | What it does |
| --- | --- |
| `"WebFetch(domain:*)"` in `permissions.allow` | Lets a sandboxed command reach any host, so the network stays open as before. It also lets the WebFetch tool fetch any page with no prompt. Needs Claude Code v2.1.186 or later. |
| `"enabled": true` | Runs each Bash command of every session and its agents in the sandbox. |
| `"failIfUnavailable": true` | When the sandbox cannot start, Claude Code stops with an error. Without it, commands run with no sandbox, and nothing tells sage. |
| `"allowUnsandboxedCommands": false` | Claude cannot run a blocked command again outside the sandbox. Only this line holds a command that asks to leave the sandbox: no sage hook checks that request. |
| `"autoAllowBashIfSandboxed": true` | A sandboxed command runs with no permission prompt. Your ask and deny rules still apply. |
| `"excludedCommands"` | These commands run outside the sandbox, with your full access: `gh` (it needs your login and the network), the state tool (it writes the logbook, which the sandbox keeps closed) and the board start (it reads its own config). They still go through your permission rules. |
| `"allowWrite"` | Lets commands write in the sage worktrees folder (the task worktrees and the pages) and in `/tmp`. On macOS, `/tmp` is a link to `/private/tmp`, so the list names both. The project's folder and Claude's own temp folder are writable without a line. |
| `"denyRead"` | Keeps sandboxed commands out of the board's config folder, which holds the board's pairing data. |
| `"denyWrite"` | Closes the 17 protected places to sandboxed commands, also inside a folder that `allowWrite` or `--add-dir` opens: the logbook, `~/.claude`, `~/.claude.json` and its backup, `~/.codex`, `~/.ssh`, the git settings (`~/.gitconfig`, `~/.config/git`) and the 10 shell start files. Exact paths only: Linux takes no pattern in a write list ([Claude Code: settings](https://code.claude.com/docs/en/settings-reference.md)). A command such as `git config --global` then fails in the sandbox. |

**Four limits of the lines**, in Claude Code and in Codex:

- A line for a linked folder closes the whole folder that the link leads to.
- A line for a link inside a place also closes the real file that the link leads to. So in a session in your dotfiles folder, edit that file by hand or outside the sandbox. `sage sandbox entries` says when it prints such a line.
- A link deeper than one level inside a place is not followed, for example a link in `~/.claude/skills/`. Its real file gets no line.
- No line closes the other name of a file with a hard link, so a write to that name changes the protected file.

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

The line also gives the limit of sage builds (`sage builds blocked`), the folders that a command may write, the network, the count of the guide's excluded commands, the known gap of git metadata, and what is missing from the block above. It prints a path in your home folder with `~`, the temp folder as `$TMPDIR`, and a path in a folder that `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `SAGE_WORKTREES` or `SAGE_HOME` names by that name. It prints no value of your environment, and it changes no file.

- **What sage reads:** `~/.claude/settings.json`, the project's `.claude/settings.json` and `.claude/settings.local.json` (also the one in the main checkout, for a worktree), and the managed settings file (`/Library/Application Support/ClaudeCode/managed-settings.json` on macOS). Claude Code merges the `excludedCommands` of all these files, so sage checks each one. Claude Code's hook input has no field for the sandbox, so sage reads the files only.
- **What sage cannot see:** a `--settings` option, the settings that your organization sends from the admin console or by a device profile. A `managed-settings.d` folder gives `strict rules`.
- **From Codex:** the Codex plugin does not know the folder of the Claude Code plugin. So in its `sage sandbox`, the Claude Code line reads the two `node` lines as `on, but may run unsandboxed`. Check the Claude Code line in a Claude Code session.
- **To undo it:** set `"enabled": false` in the `sandbox` block, or remove the block and the `WebFetch(domain:*)` entry. Then start a new session.

| Command | Does |
| --- | --- |
| `sage sandbox` | Prints one line for Claude Code and one for Codex: the state of the sandbox, the folders that a command may write, the network, the known gap of git metadata and what is missing, also each line of `sage sandbox entries` that your lists miss and each place that can have no line. It reads the settings files and the links of the protected places, and changes nothing. The chief runs it when you ask, and you can run it in Terminal. |
| `sage sandbox entries` | Prints the lines to paste for this machine: the 3 lines of `excludedCommands` (`gh *`, and the state tool and the board start with the full path of the installed sage plugin; only the Claude Code plugin prints them), Claude Code's `denyWrite` list and Codex's `[permissions.sage.filesystem]` rows for the protected places. When a place or a tool can have no line, one sentence says which one and why. It changes nothing. |

## Codex

Codex's sandbox is a boundary of the operating system around each command that Codex runs. Agents get the sandbox of the session: an agent's own file cannot change it ([Codex: Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents.md)). Under full access (`sandbox_mode = "danger-full-access"`), there is no sandbox.

The steps below give Codex a sage permission profile. It starts from Codex's `:workspace` profile, and it also lets commands write the project's `.git` folder (but not its hooks and its config) and the sage worktrees folder, with the network on ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). On macOS, Codex starts each sandboxed command through `/usr/bin/sandbox-exec` with the profile, and when it cannot make the profile, the command does not run ([Codex source: seatbelt.rs](https://github.com/openai/codex/blob/06f334aa4b053023c5b4199dde0ba9c004d64820/codex-rs/sandboxing/src/seatbelt.rs#L43-L62)).

sage reads your config and tells you the state of the sandbox. The hooks keep all their rules in this version, also with the sandbox on. For Claude Code, see [Claude Code](#claude-code).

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
   - **`approval_policy = "never"`**: Codex never asks, and a command that the sandbox blocks fails. Put this line at the top of the file, next to `default_permissions = "sage"` and above the first line that starts with `[`. The cost: each command that must run outside the sandbox fails, also the ones that a build needs ([the approval prompts](codex.md#the-approval-prompts-of-each-task)), and sage has not tested its own work in Codex with this setting.
5. Start a new session in the project's folder. From your home folder, the profile keeps only the `.git/hooks` and `.git/config` of the home folder itself closed, so a command can write those of each project in it. In the desktop app, keep the permission mode under the composer at the default: the mode that you choose there is the mode of the chat and of its agents.
6. Check it: run `node <the sage plugin's folder>/skills/sage/sage.mjs sandbox` in Terminal, in the project's folder (the plugin's folder is in `~/.codex/plugins/cache/sage/sage/`). The Codex line must end with `missing: none`, and its state depends on your choice in step 4:
   - With no `approval_policy` line: `on, but may run unsandboxed`, with `you can approve a command outside the sandbox`. The next part tells why.
   - With `approval_policy = "never"`: `on, fails closed`.
7. To see the sandbox refuse a write, first go to the project's folder in Terminal (from your home folder, the sandbox lets this write pass), then run `codex sandbox -P sage --log-denials touch ~/sandbox-probe .git/hooks/sandbox-probe`. It must fail with `Operation not permitted`. If it does not fail, delete `~/sandbox-probe` and `.git/hooks/sandbox-probe`, and check the steps again.
8. Prove it: in a new session, ask the chief "prove the sandbox" ([The probe](#the-probe)). The result must start with `Sandbox live:`. Each other result starts with `Not` and gives the next step.

What each line does:

| Line | What it does |
| --- | --- |
| `default_permissions = "sage"` | Makes the `sage` profile the permissions of each new session. |
| `extends = ":workspace"` | Starts from Codex's `:workspace` profile: commands write in the session's workspace and the temp folders, and the workspace's `.git`, `.agents`, `.codex` and `.aws` folders stay read-only. |
| The 18 `"read"` rows | Close the 17 protected places to commands: the logbook, `~/.claude`, `~/.claude.json` and its backup, `~/.codex`, `~/.ssh`, the git settings and the 10 shell start files. `read`: "Commands cannot create, modify, rename, or delete files there" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). Exact paths only, because Codex takes no pattern for `read` or `write`; when a setting moves a folder (`SAGE_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`) or a place is a link, use the rows that `sage sandbox entries` prints (ask the chief "what are the sandbox entries?"). |
| `"~/sage-worktrees" = "write"` | Lets commands write in the sage worktrees folder: the task worktrees and the pages. |
| `".git" = "write"` under `":workspace_roots"` | Lets commands write the workspace's `.git` folder, so that `git commit` and `git worktree add` can work in the sandbox. It also opens a known gap: see below. |
| `".git/hooks" = "read"` and `".git/config" = "read"` | Keep these two read-only: git runs what they name later, outside the sandbox (a hook, or a program in a setting such as `core.fsmonitor` or `core.hooksPath`). The more specific line wins over `".git" = "write"` ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). The cost: a command that writes the git config fails in the sandbox, such as `git push -u` (it records the upstream branch), `git remote add` or `git config`, and Codex asks you to run it outside. |
| `"~/.config/sage-board" = "deny"` | Keeps commands out of the board's config folder, which holds the board's pairing data. `deny`: "Denies both reads and writes under the path" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)). |
| `enabled = true` under `network` | Lets commands reach the network directly. Without `features.network_proxy`, Codex checks no host list. |

**Your own rows can open a protected place.** `sage sandbox` names each of these rows under `missing`:

- A `"write"` row inside a protected place: remove it.
- A `"read"` row of sage under a `"deny"` row of yours: leave out the `"read"` row, because it lets commands read there. "A more specific path can also reopen a narrower subtree inside a broader deny" ([Codex: Permissions](https://learn.chatgpt.com/docs/permissions.md)).

**Git metadata is a known gap.** Codex keeps only the `.git` at the top of each folder that a command may write read-only ([Codex: Agent approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security.md)). With `".git" = "write"`, the two read lines keep `.git/hooks` and `.git/config` closed, but not the rest of `.git`.

- So a sandboxed command can write `.git/commondir`, which sends git to another folder for its config and hooks, and put a config there that names a program in `core.fsmonitor` or `core.hooksPath`. It can also change a submodule's config and hooks in `.git/modules`, or a config file that another config includes.
- Also without the `.git` line, a command can change the `.git` file of a worktree in `~/sage-worktrees` or of a submodule, because Codex protects only the `.git` at the top of each folder.
- The sandbox does not run that program. The next git command that runs outside the sandbox runs it, with your full access: your own git, a command that you approve, or the git that the state tool runs.
- sage cannot see such a write. The `sage sandbox` line names the gap (`known gap: git metadata`) while the sandbox is on.
- To close it for the project's own `.git` folder, remove the `".git" = "write"` line (the two read lines then change nothing). Codex then keeps all of `.git` read-only.
- The cost of that: `git commit`, `git worktree add`, `git fetch` and each other command that writes `.git` fails in the sandbox, and Codex asks you to run it outside the sandbox ("This is why commands like `git commit` may still require approval to run outside the sandbox", [Codex: Advanced configuration](https://learn.chatgpt.com/docs/config-file/config-advanced.md)). With `approval_policy = "never"`, it fails. The gap stays for the worktrees in `~/sage-worktrees`.
- An agent that follows its brief does not write these files: like the `gh` gap in Claude Code, it needs an agent that acts against its brief on purpose.

The `sage sandbox` line has the same states as in [Claude Code](#claude-code). In Codex:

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

## The probe

The probe proves that the sandbox is live in this session, in Claude Code and in Codex. It is a script of its own, `skills/sage/probe.mjs` in the sage plugin's folder, so that it runs inside the sandbox (the state tool runs outside). When you ask "prove the sandbox", the chief runs it as a command of its own and records its result in the logbook, with the line of `sage sandbox` as the reason. The probe always ends with exit code 0, it writes no content, and it removes at once each file that it makes, and no other file (when the operating system refuses the removal, the line of that place names the file that stays):

1. It tries to make a check file, `.sage-probe-<random>`, in the logbook. When the file opens, it removes the file, tries no place, and prints `Not sandboxed`, with the three causes: the sandbox is off, this session can write the logbook (it started in the home folder, or with `--add-dir`), or your settings open the logbook's folder and no line closes it. When the file's mode refuses it, or a refusal comes with no sandbox's mark in the environment (`SANDBOX_RUNTIME` or `CODEX_SANDBOX`), such as a locked folder, the probe prints `Not proved` and tries no place.
2. When the sandbox refuses the check file, the probe tries each protected place. It sets the times of the place, of each link on the way, and of each file and folder directly inside it, and it tries a link directly inside a place in the same way, with its end. Where a place or an end does not exist yet, it makes an empty file at the first missing part, with an exclusive create, and removes it at once.

What the result means:

- `Sandbox live:` at the start: the operating system refused every try, at each of the 17 places. Nothing changed.
- `Not proved:` with a list of places: the operating system did not refuse a try there. The list names each place and the path. An open place gets a new change time (its modification time can move by less than a microsecond, because the probe rounds it), and so does the folder where the probe made a file.
- `Not tried:` in the result: the sandbox hides a folder, so the probe tries only the folder itself. Claude Code hides `~/.ssh` by default ([Claude Code: Bash sandboxing reference](https://code.claude.com/docs/en/sandbox-reference.md#credentials-hidden-by-default)). There, only `sage sandbox` checks what the folder holds or links to, through your list.
- On Linux, the sandbox library puts an empty copy in place of a hidden folder. The probe can then name that folder as open, although only the copy is. sage has not tested this case.
- The probe does not look deeper than one level inside a place, and it does not follow a deeper link.

In a session that starts in a project, the sandbox refuses almost every home place also without your list. So there the probe proves the sandbox, and `sage sandbox` checks your list.

A test on a Mac in CI shows what the list adds. With the home folder writable, the list closes each place again, and a file elsewhere in the home folder stays writable.

## What the hook does not stop

sage's hooks guard ordinary commands against honest mistakes: a push to main, a force-push, a merge by an agent, a write into the logbook. They do not stop an agent that acts against its brief on purpose. For example, these pass the hooks:

- a command built at run time: a variable in a program or a path, a script file, or code in `node -e` or `python -c`;
- a wrapper program, an alias, a git alias or hook, or a gh extension that the hook does not know;
- a merge or a branch write through GitHub's API with `curl`, or with the chief's `gh api`;
- text piped into a shell.

A path with a literal start still counts by that start: `rm -rf ~/sage-worktrees/*` is refused.

Against these, the guards are GitHub's protection of main, the merge check, the sandbox and your own phrases. [SECURITY.md](../../SECURITY.md#known-limits) gives the known limits, and [The rules in Codex](codex.md#the-rules-in-codex) gives the limits that only Codex has.
