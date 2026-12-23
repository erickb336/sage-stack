---
id: agent-ready-tools
name: Agent-ready tools
applyWhen: you make or change a tool, script or utility of a project that someone will use again, such as one that starts a server, loads data or makes a release. Not for product code, a one-off command or the use of a tool that exists.
source: this kit's own words; the test adapts the parity test of the agent-native-architecture skill (github.com/marcusrbrown/systematic), the idea of one self-describing command with a skill file adapts CLI-Anything (github.com/HKUDS/CLI-Anything), and the rules for the command adapt the Command Line Interface Guidelines (clig.dev) and Anthropic's "Writing effective tools for agents" (anthropic.com/engineering/writing-tools-for-agents)
---

Make the tool so that the owner later asks in plain words, and a fresh agent does the whole job, in Claude or in Codex.

**1. Build only what is needed**

- Extend an existing tool before you make a new one.
- When no person will ask for the job again, stop at a script and one line in the agent guide (part 5). Else make one command and one skill file.
- Keep the skill file in the project's repository; make a plugin only when other projects or other people use the tool too.

**2. The command**

Write it in the project's repository and language.

- **No questions.** Each input is an argument, with a safe default where possible.
- **Safe to run twice.** The second run finds the work done, gives the same result and succeeds.
- **Status.** It checks the real thing, not only a saved file, and changes nothing. "Stopped" is an answer, not an error.
- **Clean stop,** when it starts something. It ends only what it started, proved by a token in a state file that git ignores, never by a port, a program name or a process id. With nothing to end, it succeeds.
- **Long runs.** A command that keeps running holds the terminal and prints one ready line. The skill file tells the agent to run it as a background task.
- **Short output.** The result comes first, always in one form, such as `state=running url=...`. The exit code is 0 only for success.
- **Errors.** Each one says what is wrong and gives a next command that is safe to run.
- **Help.** `--help` shows each subcommand with an example.

**3. The skill file**

Claude and Codex read the same file. It says when to use the command, what to run and how to read each result. The logic stays in the command.

- Name it after the job (`run-dev-server`, not `devtool`): an agent may see only the name.
- Put the owner's likely words in the description.
- Add one line to the agent guide: the job, the command and the skill.

**4. The owner's yes**

A tool gives no new authority. When it touches a live system, money, secrets or publishing, its help and its skill file both say: ask the owner first.

**5. Where the files go** (read in the docs on 2026-12-22)

- **Skill file:** `.agents/skills/<name>/SKILL.md`, with `name` and `description` in the frontmatter ([Codex](https://learn.chatgpt.com/docs/build-skills.md)).
- **For Claude:** `.claude/skills/<name>`, a symbolic link to `../../.agents/skills/<name>` ([Claude Code](https://code.claude.com/docs/en/skills.md)). Where links do not work, put a `SKILL.md` there with the same frontmatter and one line that points to the real file.
- **Agent guide:** `AGENTS.md` at the root. A `CLAUDE.md` in the project needs the line `@AGENTS.md`, because Claude Code then reads only `CLAUDE.md` ([memory](https://code.claude.com/docs/en/memory.md)).

**6. The test**

Try each path once: run, run again, status, stop, stop again, and one error. Then give a fresh agent only the repository and one plain request. It does the whole job with no question and no hand step. Repair each gap in the tool or its text. When you cannot start an agent, follow the skill file word for word in a fresh clone, and say so.
