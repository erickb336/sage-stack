# Security

sage runs agents on your machine, and it guards git and the logbook with a hook. A hole in it can let an agent do more than you allowed. This page tells you how to report such a hole.

## Report a vulnerability

Report it privately, through GitHub's private vulnerability reporting: open the repository's **Security** tab, then **Report a vulnerability**. Do not open a public issue or pull request for it.

Give the version (the commit), the steps that show the problem, and what an agent or a person can do with it. You get an answer on the report. sage is a project of one maintainer, so there is no fixed response time.

## In scope

- The sage hook (`packages/sage-claude/hooks/`): a way for an agent to push to main, merge, write a logbook file, read the board config, or run a plugin command with your real home, past a hard rule.
- The four hard rules (`packages/sage-core/hard-rules.mjs`, described in [How sage works](docs/guide/how-it-works.md#the-four-hard-rules)): an ordinary command, with literal paths, that changes your settings, reads a credential file, pushes to main, merges as an agent, destroys a checkout or another task's worktree, or records your yes, in sage mode, in either provider.
- The state tool and the merge check (`packages/sage-core/`): a way to make an unreviewed commit pass the merge check.
- The board server (`packages/sage-board/`): access from outside the Mac, or a page that runs text from a logbook as code.
- The Codex plugin's hooks (`packages/sage-codex/`).
- The sandbox reader (`packages/sage-core/sandbox-state.mjs`): a settings file that `sage sandbox` reads as `on, fails closed` while the provider can run a command outside its sandbox other than the guide's excluded commands, or a line that prints a secret or a value of the environment.

## Known limits

These are known, and they are not new reports:

- The hook stops mistakes and the usual habits of an agent, not an agent that acts on purpose. A script that builds a command while it runs can pass the hook. The operating system's sandbox of Claude Code and of Codex stops such a script from writing outside the folders that it allows, but sage cannot turn it on: you do, with the steps in [Turn on the sandbox](docs/guide/sandbox.md#claude-code) and [in Codex](docs/guide/sandbox.md#codex). `sage sandbox` shows whether it is on. The sandbox does not cover everything. An excluded command runs outside it with your full access: in the guide, `gh`, the state tool and the board start. `gh` is a known gap, because it can run a command that an agent set up earlier, for example with `gh alias set --shell`. Git metadata is a known gap too: in both providers, a sandboxed command can write files in a `.git` folder other than its hooks and config (for example `.git/commondir`, a submodule's config, or the `.git` file of a worktree in `~/sage-worktrees`), and git runs a program that they name later, outside the sandbox. `sage sandbox` names the gap, but it cannot see such a write; the guides tell what closes it and what it costs. The state tool starts no program from a folder that the sandbox lets a command write (`sage lint` runs ast-grep only from sage's tools folder), but it starts `git`, `gh` and `ps` by name, and the guide's entries start `node` by name: a folder of your `PATH` that a sandboxed command can write is a way out. In Codex, a command that you approve, or that an allow rule in a rules file names, also runs outside the sandbox. The hooks keep all their rules also with the sandbox on.
- In Codex, a sage hook runs only while you trust its entry in your hooks file. A plugin update keeps that trust. After the install, and when `hooks install` changes an entry, trust it with `/hooks`. Until then, no hard rule holds.
- The hooks guard ordinary commands against honest mistakes, not disguised forms (T815, T909; standing order 70). They judge only the programs that a command line runs and the literal paths in their words, not free text. So these pass the hooks: a variable, a substitution or a pattern in a program word, an option, a remote or a path (the literal part before the first expansion still counts, and a push or a git command that throws work away counts in the current folder and in the last folder that the hook could read, when its own folder cannot be read; so does a literal path of a removal, when it exists there); a wrapper program that the reader does not know, an alias and an unusual option order; a merge or a branch write through GitHub's API with `curl` or `wget`, or with the chief's `gh api`; a git alias, a renamed copy of gh or Codex, and the chief's gh aliases and extensions; a git setting that redirects a push, a git hook and a write under a `.git` folder; code (a script, `node -e`, `python -c`) that pushes, merges or builds a logbook path, and a file that a later command runs; text piped into a shell; PowerShell's own syntax; and gh settings that run another program. No hook checks an MCP tool, except a terminal tool. The rest of an agent's rules are guidance (`core/references/working-rules.md` in the plugin), and a break of one is not a hole. GitHub's protection of main, the merge check and the owner's phrases guard against deliberate tricks. The Codex gate uses the same module as the Claude hook.
- An agent that holds your GitHub token can remove branch protection or merge a pull request. A separate GitHub identity for agents is planned and not built yet.
- A tiny task without a risk flag merges after its checks pass, with no review and no QA. The chief sets the size of each task.
- A docs-only pull request merges after its checks pass, with no review and no QA, also with a risk flag. The merge check reads its changed files from git, and the files of each commit since its merge base: only Markdown, text and picture files under a `docs` folder, README, CHANGELOG, LICENSE and CONTRIBUTING files, and a project's own `docs_paths` count. A file in a dot folder, a symlink and a submodule never count. A project can widen the list, but not to every file.
- A raw TCP forward to the board server, such as `ssh -L`, passes its check for a request from the Mac. It is not supported.
- The board has no sign-in. So any account or program on the Mac can read the board on 127.0.0.1: the tasks, gates, briefs and findings of every logbook. A request counts as from the Mac when it comes from a loopback address, with a loopback Host and no `Forwarded` or `X-Forwarded-*` header.

The forms that pass the hooks are in [What the hook does not stop](docs/guide/sandbox.md#what-the-hook-does-not-stop).
