# sage-stack

**sage-stack is a multi-agent development stack for Claude Code and Codex: a team of agents builds, reviews and proves your work, and you review results instead of code.** What you get: each change as a pull request with its evidence (tests, reviews and QA), questions only about the product, and [one board](#the-board) for all the work.

<a href="docs/assets/loop-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/loop-dark.svg">
  <img alt="How sage works: you send a request to the chief of staff, which briefs the team and keeps the logbook. For each pull request, one lead runs the build with its tests and CI, the reviews and QA; findings and QA failures go back to the build. A clean result becomes a pull request. The outer loop seals each lesson." src="docs/assets/loop-light.svg" width="100%">
</picture>
</a>

<p align="center"><a href="https://github.com/erickb336/sage-stack/actions/workflows/check.yml"><img alt="checks" src="https://github.com/erickb336/sage-stack/actions/workflows/check.yml/badge.svg"></a> <a href="LICENSE"><img alt="licence" src="https://img.shields.io/github/license/erickb336/sage-stack"></a></p>

**Status:** early, used every day by its author to build sage-stack itself. Claude Code is supported; in Codex (the CLI and the desktop app), sage mode, autopilot, the shared logbook and the board phrases work through the sage plugin ([sage in Codex](docs/guide/codex.md)). Tested on macOS, and in CI on Ubuntu (Linux); Windows is not supported.

Start with the [Quick start](#quick-start). Then follow one task from start to merge in [Learn sage in 5 minutes](docs/guide/learn-sage.md).

## How sage works

1. **You ask.** You turn on sage mode, and the session becomes your chief of staff. You say what you want, in your own words.
2. **The chief frames it.** It makes one task, or a milestone of tasks, and asks you only the product questions, each with a recommendation.
3. **Agents do the work.** They design, build, review and test each task, each agent in its own git worktree. The routes, the states and the limits: [How sage works](docs/guide/how-it-works.md).
4. **You get the result:** a pull request with its evidence. You merge it, or autopilot merges it after its clean cycles.

## The board

The board shows the work of every chief, in the chat and in a browser on your Mac. Send `show board` in a chief's chat: you get a short digest, and a link that opens the board and pairs the browser. A paired browser can answer questions; until you pair, the board only reads.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-dark.png">
  <img alt="The board in a paired browser, with SAMPLE DATA: Needs you first, with two questions, their answer buttons and the chief's pick; then the agents at work, the progress of each milestone and the tasks done in 7 days." src="docs/assets/board-light.png" width="100%">
</picture>

<table><tr>
<td width="50%" valign="top"><b>Questions</b><br>Each question that holds a task shows its answers, the cost of each and the chief's pick. In a paired browser, you answer on the board.<br><a href="docs/assets/board-question-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-question.png"><img alt="The question view, with SAMPLE DATA: the chief's question, two answers with the next step and cost of each, the chief's pick and the Send answer button." src="docs/assets/board-question-light.png" width="100%"></picture></a></td>
<td width="50%" valign="top"><b>Milestones</b><br>The Tasks page groups every task by milestone, priority, chief or state, with the progress of each milestone and the next step of each task.<br><a href="docs/assets/board-tasks-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-tasks.png"><img alt="The Tasks page, with SAMPLE DATA: the tasks by milestone, each with its priority, title, state, chief and next step." src="docs/assets/board-tasks-light.png" width="100%"></picture></a></td>
</tr><tr>
<td width="50%" valign="top"><b>Pull requests</b><br>The graph shows which pull request waits for which, and which two may conflict. The list groups them by what happens next.<br><a href="docs/assets/board-pr-graph-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-pr-graph.png"><img alt="The Pull requests graph, with SAMPLE DATA: a box for each pull request or task, an arrow to each task that waits for it, and a dashed line between two that may conflict." src="docs/assets/board-pr-graph-light.png" width="100%"></picture></a></td>
<td width="50%" valign="top"><b>Reader</b><br>The board opens what the agents made in its reader: the design versions side by side, the arena, pages, briefs and reports.<br><a href="docs/assets/board-design-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-design.png"><img alt="The reader, with SAMPLE DATA: the design versions v1 and v2, the Compare two switch, and v2 with its notes and screens." src="docs/assets/board-design-light.png" width="100%"></picture></a></td>
</tr><tr>
<td width="50%" valign="top"><b>Agents</b><br>The Agents page shows each chief, its leads and their helpers at work, against the agent limit of the project.<br><a href="docs/assets/board-agents-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-agents.png"><img alt="The Agents page, with SAMPLE DATA: the seats of each chief against the limit, and each lead as a card with its helpers." src="docs/assets/board-agents-light.png" width="100%"></picture></a></td>
<td width="50%" valign="top"><b>Tour</b><br>A 9-second loop of the board. Watch the <a href="docs/assets/board-tour.mp4">full tour in 9 parts</a> (MP4, 53 seconds), or read the <a href="docs/guide/board.md">board guide</a>.<br><img alt="A short loop of the board, with SAMPLE DATA: every task, milestone and session is made up. The Overview zooms in on Needs you, then a click opens one task." src="docs/assets/board-walkthrough-dark.gif" width="100%"></td>
</tr></table>

## Quick start

For Claude Code. For Codex, see [In Codex](#in-codex) below. Before you start:

- Install Claude Code v2.1.295 or later and sign in, with a Claude plan or API credits ([install Claude Code](https://code.claude.com/docs/en/setup)). An older version runs sage, but a hook that fails or times out then lets a shell command run ([why](docs/guide/using-sage.md#the-merge-check-and-the-hooks-time-limit)).
- Install Node.js 20 or later (the minimum; CI runs the tests on Node 24), git and `gh`, and log in to `gh` (`gh auth login`). sage uses `gh` and your project's GitHub remote for pull requests; without a remote, work stops at a verified branch.

1. Install sage, in a terminal:
   ```sh
   claude plugin marketplace add erickb336/sage-stack
   ```
   ```sh
   claude plugin install sage@sage
   ```
   You see `Successfully installed plugin: sage@sage (scope: user)`.
2. Start a new session in a project folder: run `claude`. A session that was already open does not get sage.
3. Send the on phrase, the words below, as a message of its own, with no other words:
   ```text
   sage mode
   ```
   You see: the chief says that sage mode is on, and waits for your request.
4. Say what you want in the next message, for example `Fix the crash on an empty search.`
   You see: the chief frames the task, asks its product questions in one batch, then brings evidence and a pull request.

To update sage, run this in a terminal, then start a new session. To stop a task or uninstall sage, see [Using sage](docs/guide/using-sage.md).
```sh
claude plugin update sage@sage
```

> **Warning:** before you use milestones (tasks of one goal) or tasks that wait for other tasks, update sage and restart every session that was already open. An older session still merges a waiting task, or a task of a milestone that you did not approve.

### In Codex

The same phrases, logbook and board work in Codex. You need Codex 0.164 or later and its CLI (also for the desktop app), a multi-agent v2 model for the chief and its agents, and two lines in your Codex config: `[agents]` and `max_concurrent_threads_per_session = 10`. You also need Node.js 20 or later, `gh` logged in, and a GitHub remote for the project (see [What you need](docs/guide/codex.md#what-you-need)).

1. Add the sage marketplace and install sage, in a terminal:
   ```sh
   codex plugin marketplace add https://github.com/erickb336/sage-stack.git
   ```
   ```sh
   codex plugin add sage@sage
   ```
2. Install sage's hooks once on each computer with the plugin's `hooks install` command, then run `codex` in a project folder and choose **Trust all and continue** at the "Hooks need review" screen ([Install](docs/guide/codex.md#install), step 3). Without that trust, no sage hook runs, so do the [gate check](docs/guide/codex.md#check-that-the-sage-gate-runs).
3. Send `sage mode` alone, then your request. Codex asks you at least 5 times in each small task (the worktree, the add, the commit, the push and the pull request): read the choices, then approve ([The approval prompts](docs/guide/codex.md#the-approval-prompts-of-each-task)).

## What to say

| Say | What happens |
| --- | --- |
| `sage mode` | The session becomes your chief of staff. Send your request next. |
| Your request, in your own words | The chief frames a task, asks its product questions in one batch, then brings evidence and a pull request. |
| `show board` | The board in the chat, and on a Mac in the browser too. |
| `show status` | The task states, the agents, what needs you, and the tasks with no priority. |
| `autopilot on` / `autopilot off` | Verified pull requests merge by themselves after their clean cycles, or wait for you. Autopilot starts off. A phrase that you send while the chief works counts too; in Codex, such an on phrase counts once Codex's record shows its delivery ([Autopilot in Codex](docs/guide/codex.md#autopilot-in-codex)). |
| `arena` in your request | Three designs from different agents, and a judge that combines the best parts ([The arena](docs/guide/how-it-works.md#the-arena)). |
| "Take T12 from the other chief" | For a task of another live session, Claude or Codex: the chief asks you a takeover question. Your answer moves the task; its branch, pull request and verdicts stay. |
| Nothing, when a session stops | Its work passes to the first live session that writes (pick-up). A session is stopped when it ended, when its program is surely gone (seen twice, then not running), or after 8 h with no action, no agent at work and no open question. That chief then tells you in one chat line what passed to it. |
| "Move this project to a shared logbook" | The chief shows a preview and asks you once, then puts the open tasks of Claude and Codex in one logbook ([Shared logbooks](docs/guide/using-sage.md#shared-logbooks)). |
| `sage mode off` | A normal session again. Autopilot goes off too. |
| `sage help` | Every phrase, and whether sage mode and autopilot are on. |

Send `sage mode`, `autopilot on`, `autopilot off`, `sage mode off` and `sage help` alone, as the whole message. Every phrase and its exact rules: [Every phrase](docs/guide/using-sage.md#every-phrase).

## Why "sage"?

<a href="docs/assets/hero-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
  <img alt="sage: your chief of staff for Claude Code and Codex. A hooded toad sage, the chief of staff, meditates in a misty mountain world, with its team on a loop: designer, PE, implementer, arena judge, code reviewer, security reviewer, UX reviewer and QA." src="docs/assets/hero-light.svg" width="100%">
</picture>
</a>

In *Naruto*, a sage stays still to gather natural energy, and sees more than in normal combat. sage mode works the same way (a mode that you turn on by name comes from pstack's **poteto mode**):

- **It stays still.** The chief of staff changes no files.
- **It gathers energy.** Agents work in parallel, each in its own git worktree.
- **It sees the whole.** It keeps the logbook, groups the tasks of one goal into a milestone, and gives a mistake that comes back a lasting fix.

## Under the hood

- **Two loops.** The inner loop turns a request into a verified pull request; findings and a QA fail go back to the build. The outer loop [seals the lesson](docs/guide/concepts.md): a mistake that comes back twice gets a lasting fix at the highest level that works.
- **The chief** changes no files. It runs the design and the PE check (principal engineer), keeps the logbook, and merges when autopilot is on.
- **One lead for each pull request** runs the build, the reviews, QA and the repairs, with up to 9 helpers at once, and reports to the chief once.
- **Each task** has a priority, P0 to P3, and the least route for its size; a risk flag adds the security review. A **cycle** is one full set of fresh reviews and QA on one commit.
- **Findings.** A medium or high finding goes to a repair round. A low finding never blocks a merge.
- **One core.** Claude Code and Codex share the routes, the rules, the logbook and the board, so a Claude chief and a Codex chief can work on one project ([One core for Claude and Codex](docs/guide/how-it-works.md#one-core-for-claude-and-codex)).
- **Rules in code.** The hooks and the state tool hold the rules, and the merge check reads the verdicts ([Rules held in code](docs/design/rules-in-code.md)).

## Learn more

- [Learn sage in 5 minutes](docs/guide/learn-sage.md): one small task, from your first message to a merged pull request.
- [Using sage](docs/guide/using-sage.md): phrases, questions, milestones, shared logbooks, update, stop, [clean up old worktrees](docs/guide/using-sage.md#clean-up-worktrees), [turn on the sandbox](docs/guide/using-sage.md#turn-on-the-sandbox), uninstall and troubleshooting. Also [Concepts](docs/guide/concepts.md), [principles](docs/guide/principles.md) and the [FAQ](docs/guide/faq.md).
- [Rules held in code](docs/design/rules-in-code.md): every rule that the hooks and the state tool hold, and what they do not stop.
- [SECURITY.md](SECURITY.md): how to report a vulnerability, and the known limits; see also the [Known limits in Codex](docs/guide/codex.md#known-limits-in-codex). The [board server](docs/guide/board.md#the-board-server) and [Remote Control](docs/guide/remote-control.md) (sessions from your phone) need macOS.
- [What's new](https://github.com/erickb336/sage-stack/releases). The [docs index](docs/README.md) lists every page.

## Credits and licence

Built on [pstack](https://github.com/cursor/plugins/tree/main/pstack) and poteto mode by [Lauren Tan (poteto)](https://github.com/poteto). The name nods to Sage Mode in *Naruto*; the drawings are original ([all credits](docs/guide/faq.md#credits)). MIT licence ([LICENSE](LICENSE)); pstack's text keeps [its MIT licence](principles/LICENSE-pstack).
