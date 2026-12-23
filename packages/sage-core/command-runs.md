# The commands of a tool call, and the programs that they run

`command-runs.mjs` holds the rules that both hooks share for the programs of a command line, as the command reader (`programsRun`) sees them (T815). None of them runs the command that it judges.

- `toolCommands(tool, input)` gives the command lines of a tool call. For Bash, Monitor and PowerShell this is the field `command`. For a terminal MCP tool (`mcp__terminal__*`) it reads a command string, a list of words (each word quoted, so `["bash", "-lc", "git push"]` reads as a shell with its script), and a program with its `args` in a second field. The fields `title`, `name`, `description` and `cwd` are not commands.
- `stateToolRun(command, cwd)` gives each run of `sage.mjs`: node or the script itself as the program. A program that only reads the file is no run.
- `ghRuns(command, cwd, path)` gives each gh run's command words and, for `gh api`, its method (core's `ghApiMethod`).
- `agentGh` allows the listed reads, including `gh status`, `gh workflow list` and `gh auth status` without `--show-token` or `-t`. It allows only three writes: `gh pr create`, `comment` and `edit`. `agentGhWhy` gives the reason.

The merge rule is `mergeRun`, a method of `createCommandPolicy`, because it needs the policy's pull request pattern for the one merge form.

These rules guard the common forms against honest mistakes. A wrapper program that the reader does not know, a variable or a substitution in a program word, code (`node -e`), a script and text piped into a shell can build a command while the line runs. These are limits of the hook ([What the hook does not stop](../../docs/guide/sandbox.md#what-the-hook-does-not-stop)). The sandbox, GitHub's protection of main and the merge check are the guards.
