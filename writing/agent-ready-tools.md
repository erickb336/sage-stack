---
id: agent-ready-tools
name: Agent-ready tools
applyWhen: you make or change a script, a utility or a tool that stays in a project. Not for the product's own code, a temporary script that you delete after the work, or the use of a tool that exists.
source: this kit's own words; the test adapts the parity test of the agent-native-architecture skill (github.com/marcusrbrown/systematic), the idea of one self-describing command with a skill file adapts CLI-Anything (github.com/HKUDS/CLI-Anything), and the rules for the command adapt the Command Line Interface Guidelines (clig.dev) and Anthropic's "Writing effective tools for agents" (anthropic.com/engineering/writing-tools-for-agents)
---

The owner opens the project in Claude or Codex and asks in plain words. A fresh agent does the whole job and installs nothing beyond the project.

| Your tool | What it needs |
| --- | --- |
| Each one | Parts 1 to 3 |
| It keeps running (a server) | Also part 4 |
| It has several steps, or its result needs an explanation | Also part 5 |
| It can delete or overwrite data that cannot be restored, publish, send a message, spend money or change a live system | Also part 6: the owner's yes |

**1. The command**

Extend an existing tool before you make one. Keep each form that works today: an unseen job can use it. Use only the project's language and packages.

- **One documented command.** `--help` shows each form with an example.
- **No prompts.** Each input is an argument, with a safe default where possible.
- **Safe to run twice.** The same run again succeeds and does no harm.
- **Short output.** The result comes first, always in one form (`rows=120 skipped=2`). Only success has exit code 0.
- **Errors.** Each says what is wrong and names a safe next step.
- **Secrets** come from where the project keeps them. No form prints one.

**2. The line in `AGENTS.md`**

At the root, add one line: the job in the owner's likely words, the command, its result and any skill. A project's `CLAUDE.md` or `CLAUDE.local.md` needs the line `@AGENTS.md` (`@../AGENTS.md` in `.claude`): Claude Code then reads only that file ([memory](https://code.claude.com/docs/en/memory.md)).

**3. The test**

Run it twice, and cause one error. For part 6, use only `--dry-run`, or test data that touches nothing real. Then give a fresh agent only the repository and one plain request. It does the job with no hand step, and asks only for part 6's yes. Repair each gap. If no agent can start, follow the text yourself in a fresh clone, and say so.

**4. A tool that keeps running**

- **Start.** It holds the terminal and prints one ready line. Its `AGENTS.md` line says: run it as a background task.
- **Status.** It checks the real thing, not a saved file, and changes nothing. "Stopped" and "cannot tell" are answers, not errors. After "cannot tell", a stop keeps the state file.
- **Clean stop.** It ends only what it started, proved by a token in a git-ignored state file, never by its port, name or process id.
- **Test** also: start again, status, stop, stop again.

**5. The skill file**

It says when to run what and how to read each result. The logic stays in the command.

- **Name:** the job (`run-dev-server`, not `devtool`).
- **File:** `.agents/skills/<name>/SKILL.md`, with `name` and `description` (the owner's likely words) in the frontmatter ([Codex](https://learn.chatgpt.com/docs/build-skills.md)).
- **For Claude:** `.claude/skills/<name>`, a symlink to `../../.agents/skills/<name>` ([Claude Code](https://code.claude.com/docs/en/skills.md)). Without links, a `SKILL.md` there has the same frontmatter and names the real file.
- Commit both. A write there can need an approval.

**6. The owner's yes**

A tool gives no new authority. For the table's last row, the tool's help and `AGENTS.md` line say: ask the owner first. This replaces a yes/no question. The agent runs the command only after the yes.

- **An option** such as `--dry-run` only shows what the command would do. The agent shows that when it asks.
- **A form that only reads** needs no new yes, unless a rule of the project or `cloud-work` asks for one.
