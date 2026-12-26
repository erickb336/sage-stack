# Sage mode and the phrases

In sage mode, the session is your chief of staff: it frames your requests as tasks, starts the agents, and asks you only what it must. You switch it with short phrases. This page gives every phrase and its rules, in Claude Code and in Codex.

## Every phrase

<!-- The phrases table comes from the code (scripts/guide-tables.mjs): change the code, then run npm run build. -->

Send each switch phrase alone, as the whole message:

| Phrase | What it does |
| --- | --- |
| `sage mode` | It turns sage mode on. |
| `sage mode on` | It turns sage mode on. |
| `sage mode and autopilot on` | It turns on both sage mode and autopilot. |
| `sage mode off` | It turns sage mode off, and autopilot with it. |
| `autopilot on` | It turns autopilot on, while sage mode is on. |
| `autopilot off` | It turns autopilot off. |
| `sage help` | It lists every phrase, and whether sage mode and autopilot are on. |

Put a board phrase at the start of a message:

| Phrase | What it does |
| --- | --- |
| `show board` or `sage board` | It shows the board of this project, and the address of the local board server. |
| `show board for all` or `sage board for all projects` | It shows the board of every project. |
| `show board for <project>` or `sage board for <project>` | It shows the board of one project. |
| `show board <task id>` or `board <task id>` | It shows one task in full. |
| `show status` or `sage status` | It shows the task states, the agents and what needs you. |

In Codex, the message `Raise this project's Sage agent limit to <n>`, alone, raises the agent limit to `<n>`, at most 50.

<!-- The end of the phrases table. -->

These words work inside a request, and switch nothing:

- `arena` or `arena <n>`: the chief runs an [arena](how-it-works.md#the-arena) for the design, with 3 candidates or the number that you give. A large task of kind ui or design gets an arena by default; `no arena` drops it.
- "Archive this project", or "restore it": the chief sets `config archived=yes` (or `no`). An archived project keeps its logbook, takes no new task and merges nothing ([Archive a project](board.md#archive-a-project)).

<a href="../assets/tip-start-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/tip-start-dark.svg">
  <img alt="The toad sage's tip: to switch sage mode on, send the words sage mode alone, with no quote marks. To switch it off, send the words sage mode off alone. With any other words, the message switches nothing." src="../assets/tip-start-light.svg" width="100%">
</picture>
</a>

## The exact phrase

A switch needs the exact phrase as the whole message. The hook removes the spaces at the ends, ignores the letter case and allows one full stop at the end. Nothing else counts: no other words, no question mark, no quote mark and no look-alike letter.

- So "sage mode. Fix the crash" switches nothing. Send `sage mode` first, then the request in a new message.
- A message near a phrase switches nothing, and the chief asks you for the exact phrase, unless your message was a question.
- Autopilot turns on only while sage mode is on. `sage mode off` turns autopilot off too.
- Only your own text turns a mode on or turns sage mode off. A phrase inside an agent's report, a notice or another session's message never does.
- When the whole text of such a message is `autopilot off` or `sage mode off`, it turns autopilot off only. When its whole text or its first line is an on phrase, the chief tells you the one step: send the phrase alone yourself, or start a session with the phrase alone as its first prompt.
- A documented limit: three sources look like your text to the hook in Claude Code. They are a prompt that Claude schedules for itself, a line written to the session's inbox, and the first prompt of a session that a program starts, such as `claude --bg "sage mode and autopilot on"`. So another session of yours can start a session with both modes on, and then send it the request as a message.
- A program can start a session only in a folder that you trust. The first time, open Claude Code in that folder and accept the trust question. Until then, a start from a script fails with "Workspace not trusted".

**While Claude works.** A message that you send while Claude works counts as when you send it alone, also an on phrase: Claude Code gives the hook that message bare. In Codex, an off phrase counts at once, and an on phrase counts once Codex's record shows it ([Autopilot in Codex](codex.md#autopilot-in-codex)).

## When sage cannot read or save the mode

sage keeps the mode of each session in one small file. When it cannot use that file, a line in the chat tells you. A fault never turns a mode on.

| The line says | What it means | What to do |
| --- | --- | --- |
| The hook "could not save the sage mode" | Your phrase switched nothing, and the mode is as it was before. After an off phrase, autopilot can still be on, and can still merge. | To stop the work now, press Esc. Then repair the folder that the line names, and send the phrase again. |
| The hook "could not read the sage mode" | sage cannot tell which mode is on, and each phrase switches nothing until you repair it. While it cannot open the file, sage refuses each merge and push. When it can open the file, but the file is damaged and sage cannot write a new one, a merge or a push can still pass. | To be sure that nothing merges, press Esc. Then repair the folder and the file that the line names. When you were sending a phrase, send it again. |
| The mode file "was damaged" | Sage mode and autopilot are now off, sage wrote a new file, and a phrase in that same message did not count. In a session that started in sage mode, or when the file still said that sage mode is on, sage refuses each merge and each push to main until you switch sage mode on or off. | Send `sage mode` alone to turn it on again, or `sage mode off` to go on without it. You see this line once. |

To repair the folder:

1. Check that the disk is not full.
2. Make the folder yours to read and write: `chmod 700 <folder>`. When that folder does not exist, do this for the folder above it.
3. When the line names a file, make it yours too: `chmod 600 <folder>/<file>`.
4. When the line comes again, move that file to another place. It is then a link, a folder or a file that is too large. The session is then like a new one, with autopilot off.

In Codex, one line covers both faults: the hook "could not read or save the sage mode".

## Start every session in sage mode

By default, each new session starts with sage mode off. To start every new session of a project in sage mode, ask the chief to run:

```sh
sage config start=sage-mode
```

- The setting is in the project's logbook, so it holds in every checkout. With a [shared logbook](shared-logbooks.md), Claude and Codex read the one setting.
- A new session, or `/clear`, then starts in sage mode. `sage mode off` still gives a normal session for the rest of the session.
- To go back, ask the chief to run `sage config start=normal`.

## Stop work

- **One task or agent:** tell the chief in your own words, for example "stop the run on T3". There is no fixed phrase.
- **Merges:** send `autopilot off` alone. Pull requests then wait for you. In Codex, Esc also stops a merge that has not called GitHub yet.
- **The chief's turn:** press Esc, as in any session.
- **Sage mode:** send `sage mode off` alone. Ask the chief to stop the running agents first, if you want them to stop too.

Nothing reaches main without a pull request, so a stopped task leaves at most a branch and an open pull request. Close them on GitHub when you do not want them.
