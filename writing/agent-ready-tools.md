---
id: agent-ready-tools
name: Agent-ready tools
applyWhen: you make or change a script, a utility or a tool that stays in a project. Not for the product's own code, a temporary script that you delete after the work, or the use of a tool that exists.
source: this kit's own words; the test adapts the parity test of the agent-native-architecture skill (github.com/marcusrbrown/systematic), the idea of one self-describing command with a skill file adapts CLI-Anything (github.com/HKUDS/CLI-Anything), and the rules for the command adapt the Command Line Interface Guidelines (clig.dev) and Anthropic's "Writing effective tools for agents" (anthropic.com/engineering/writing-tools-for-agents)
---

Make each script, utility and tool that stays in a project so that the owner asks in plain words, and a fresh agent does the whole job. It works in Claude and in Codex, from the project's repository, as soon as its folder is open, with nothing to install.

| Your tool | What it needs |
| --- | --- |
| Each one | Parts 1 to 3: the command, one line in the agent guide, the test. A small script often needs no more. |
| It keeps running (a server) | Also part 4: a status check and a clean stop |
| It has several steps, or its result needs an explanation | Also part 5: a skill file |
| It touches a live system, money, secrets or publishing | Also part 6: the owner's yes |

**1. The command**

Extend an existing tool before you make a new one. Use only the project's language and packages.

- **One documented command.** `--help` shows each form with an example.
- **No prompts.** Each input is an argument, with a safe default where possible.
- **Safe to run twice.** A second run changes nothing more, gives the same result and succeeds.
- **Short output.** The result comes first, always in one form, such as `rows=120 skipped=2`. The exit code is 0 only for success.
- **Errors.** Each one says what is wrong and names a safe next step.

**2. The line in the agent guide**

Add one line to `AGENTS.md` at the root: the job in the owner's likely words, the command, its result and any skill. A `CLAUDE.md` in the project needs the line `@AGENTS.md`, because Claude Code then reads only `CLAUDE.md` ([memory](https://code.claude.com/docs/en/memory.md)).

**3. The test**

Run it, run it again, and cause one error. Then give a fresh agent only the repository and one plain request. It does the whole job with no question or hand step. Repair each gap in the tool or its text. When you cannot start one, follow the text word for word in a fresh clone, and say so.

**4. A tool that keeps running**

- **Start.** It holds the terminal and prints one ready line. Its line in the guide says: run it as a background task.
- **Status.** It checks the real thing, not only a saved file, and changes nothing. "Stopped" is an answer, not an error.
- **Clean stop.** It ends only what it started, proved by a token in a state file that git ignores, never by a port, a program name or a process id.
- **Test** also: start again, status, stop, stop again.

**5. The skill file**

It says when to run what, and how to read each result. The logic stays in the command.

- **Name:** the job (`run-dev-server`, not `devtool`): an agent may see only the name.
- **File:** `.agents/skills/<name>/SKILL.md`, with `name` and `description` (the owner's likely words) in the frontmatter ([Codex](https://learn.chatgpt.com/docs/build-skills.md)). Codex can ask for an approval there.
- **For Claude:** `.claude/skills/<name>`, a symbolic link to `../../.agents/skills/<name>` ([Claude Code](https://code.claude.com/docs/en/skills.md)). Where links do not work, put a `SKILL.md` there with the same frontmatter and a pointer to the real file.

**6. The owner's yes**

A tool gives no new authority. Its help and its line in the guide say: ask the owner first.
