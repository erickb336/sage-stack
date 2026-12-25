# Install, update and remove sage

This page is for Claude Code. For Codex, see [sage in Codex](codex.md).

## Install

You need Claude Code v2.1.295 or later. With an older version, a hook that fails or times out does not block a shell command. Check it with `claude --version`, and update it with `claude update`.

Run these two commands in a terminal, then start a new session:

```sh
claude plugin marketplace add erickb336/sage-stack
```

```sh
claude plugin install sage@sage
```

For pull requests and the merge check, you also need `gh`, logged in (`gh auth login`), and a GitHub remote for the project. Without them, the work stops at a verified branch.

## Update

sage never updates on its own. Update only at a quiet moment, when no lead or agent runs in any project on this Mac: an update replaces sage's files under each running session. Only you approve an update: the chief never runs it.

To see whether an update changes anything:

1. Refresh the marketplace copy first: run `claude plugin marketplace update sage` in a terminal. This does not change the installed sage. With an old copy, `status` often cannot tell whether sage's files changed.
2. Send `sage status` or `show status`, or ask the chief for the status in your own words. sage compares the installed sage with the newest sage on the `stable` branch, and writes nothing:

| What the status shows | What it means |
| --- | --- |
| No `update` line | An update changes nothing. sage also shows no line when it cannot read `stable`, for example offline, or in Codex when the marketplace copy is old. |
| An `update` line that says to wait for a quiet moment | A newer sage is ready, and a sage agent still runs. The line counts the agents of all projects on this Mac, or says that sage could not count the agents of every project. Do not update now. |
| An `update` line that says that only the owner approves an update | A newer sage is ready, and sage counts no agent that runs. The line gives the update commands. |
| An `update` line that says to check first that no agent runs in any project | A newer sage is ready, but sage could not read the logbook of every project. Check each project yourself before you update. |
| An `update` line that says that the newer version may have no change for this app | The `stable` branch moved, but sage cannot tell whether the files of your app's plugin changed. You can wait: an update may change nothing. |

In Codex, an old copy hides a newer sage, so do [the Codex steps](codex.md#update-and-remove).

To update in Claude Code, run these two commands in a terminal, in this order:

```sh
claude plugin marketplace update sage
```

```sh
claude plugin update sage@sage
```

- The first command reads sage's newest catalog. Claude Code does not read it by itself, because auto-update is off for a marketplace that Anthropic does not run. Keep auto-update off.
- You get the newest version on sage's `stable` branch. It holds only changes whose reviews are clean ([Where you get sage](how-it-works.md#where-you-get-sage-the-stable-branch)).
- Each running session uses the new version at its next hook event. A new hook event, a skill or an agent text needs a new session: when you are not sure, start a new session.

## Clean up worktrees and disk

Each task builds in its own git worktree, in the sage worktrees folder (`~/sage-worktrees/<project>-<hash>/`). Ask the chief in your own words, for example "clean up the old worktrees" or "how much disk does sage use?".

| Command | What it does |
| --- | --- |
| `sage worktrees` | Lists each worktree with its task, the task's state and a reason: `merged`, `concluded`, `abandoned` or `branch merged` (the prune removes it), `open` or `unknown` (the prune keeps it). |
| `sage worktrees prune --yes` | Removes each clean worktree of a finished task. It keeps a worktree with uncommitted changes, untracked or ignored files (except `node_modules` and `dist`), or unpushed commits. It deletes no branch. |
| `sage storage` | Prints the sizes of the logbook and the worktrees folder, and the 15 largest tasks. It removes nothing. |
| `sage storage plan` | Prints what a cleanup would remove, with sizes, and a token. It removes nothing. |
| `sage storage clean <token>` | Removes exactly the planned worktrees, after your yes to the plan. A plan that changed is refused. |

The chief shows you the list or the plan first. Only the chief runs a prune or a clean. Neither one removes the logbook or the pages folder.

## Uninstall

1. Stop the board server, if you used the board. Find the version on the "Version:" line under `sage@sage` in the output of `claude plugin list`, then run:

   ```sh
   v=<version> && node ~/.claude/plugins/cache/sage/sage/$v/board/cli.mjs board --stop
   ```

   If the command says "Cannot find module", use a folder name from `ls ~/.claude/plugins/cache/sage/sage/`.
2. If you installed the board's login service, stop it and remove its file:

   ```sh
   launchctl bootout "gui/$(id -u)/dev.sage.board"
   ```

   ```sh
   rm ~/Library/LaunchAgents/dev.sage.board.plist
   ```

3. If the folder `~/.local/share/sage-board` exists, remove it with `rm -r ~/.local/share/sage-board`. Copy any HTML file in its `pages/` folder that you want to keep first.
4. If you set up the Remote Control server, send `/sage:remote-control server off`, then `/sage:remote-control off`. If a folder's `.claude/settings.json` has the line `"agent": "sage:chief-of-staff"`, remove it.
5. Remove the plugin and the marketplace:

   ```sh
   claude plugin uninstall sage@sage
   ```

   ```sh
   claude plugin marketplace remove sage
   ```

6. Start a new session. A session that was open still has sage's instructions.

The uninstall keeps your logbooks, the task pages and the board's config ([Where sage keeps things](reference.md#where-sage-keeps-things)). Delete them yourself when you no longer want the record.
