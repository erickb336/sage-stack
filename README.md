# sage-stack

**sage-stack is a multi-agent development stack for Claude Code and Codex: a team of agents builds, reviews and proves your work, and you review results instead of code.** What you get: each change as a pull request with its evidence (tests, reviews and QA), questions only about the product, and [one board](#the-board) for all the work.

<a href="docs/assets/loop-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/loop-dark.svg">
  <img alt="How sage works: you send a request to the chief of staff, which briefs the team and keeps the logbook. For each pull request, one lead runs the build with its tests and CI, the reviews and QA; findings and QA failures go back to the build. A clean result becomes a pull request. The outer loop seals each lesson." src="docs/assets/loop-light.svg" width="100%">
</picture>
</a>

<p align="center"><a href="https://github.com/erickb336/sage-stack/actions/workflows/check.yml"><img alt="checks" src="https://github.com/erickb336/sage-stack/actions/workflows/check.yml/badge.svg"></a> <a href="LICENSE"><img alt="licence" src="https://img.shields.io/github/license/erickb336/sage-stack"></a></p>

**Status:** early, used every day by its author to build sage-stack itself. Claude Code is supported; in Codex (the CLI and the desktop app), sage mode, autopilot, the shared logbook and the board phrases work through the sage plugin ([sage in Codex](docs/guide/codex.md)). Tested on macOS, and in CI on Ubuntu (Linux) with a sandbox test on macOS; Windows is not supported.

Start with the [Quick start](#quick-start). Then follow one task from start to merge in [Learn sage in 5 minutes](docs/guide/learn-sage.md).

## How sage works

1. **You ask.** You turn on sage mode, and the session becomes your chief of staff. You say what you want, in your own words.
2. **The chief frames it.** It makes one task, or a milestone of tasks, and asks you only the product questions, each with a recommendation.
3. **Agents do the work.** They design, build, review and test each task, each agent in its own git worktree. The routes, the states and the limits: [How sage works](docs/guide/how-it-works.md).
4. **You get the result:** a pull request with its evidence. You merge it, or autopilot merges it after its clean cycles.

## Quick start

For Claude Code. For Codex, see [In Codex](#in-codex) below. Before you start:

- Install Claude Code v2.1.295 or later and sign in, with a Claude plan or API credits ([install Claude Code](https://code.claude.com/docs/en/setup)). An older version runs sage, but a hook that fails or times out then lets a shell command run ([why](docs/guide/autopilot.md#when-a-check-is-slow)).
- Install Node.js 20.19 or later (or 22.12 or later on Node 22; CI runs the tests on Node 24), git and `gh`, and log in to `gh` (`gh auth login`). sage uses `gh` and your project's GitHub remote for pull requests; without a remote, work stops at a verified branch.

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

You install from sage's `stable` branch, which gets a change only after its reviews are clean ([how](docs/guide/how-it-works.md#where-you-get-sage-the-stable-branch)). sage never updates on its own: at a quiet moment, when no agent runs, follow [Update](docs/guide/install.md#update), then start a new session. To stop a task, see [Stop work](docs/guide/sage-mode.md#stop-work); to uninstall sage, see [Uninstall](docs/guide/install.md#uninstall).

### In Codex

The same phrases, logbook and board work in Codex. You need Codex 0.164 or later and its CLI (also for the desktop app), a multi-agent v2 model for the chief and its agents, Node.js 20.19 or later (or 22.12 or later on Node 22), `gh` logged in, and a GitHub remote for the project ([What you need](docs/guide/codex.md#what-you-need)).

1. Add the sage marketplace and install sage, in a terminal. To update later, see [Update and remove](docs/guide/codex.md#update-and-remove):
   ```sh
   codex plugin marketplace add https://github.com/erickb336/sage-stack.git
   ```
   ```sh
   codex plugin add sage@sage
   ```
2. Install sage's hooks once on each computer with the plugin's `hooks install` command, then run `codex` in a project folder and choose **Trust all and continue** at the "Hooks need review" screen ([Install](docs/guide/codex.md#install), step 3). Without that trust, no sage hook runs, so do the [gate check](docs/guide/codex.md#check-that-the-sage-gate-runs).
3. Send `sage mode` alone, then your request. Codex's default sandbox asks you to approve at least 5 commands in each small task ([The approval prompts](docs/guide/codex.md#the-approval-prompts-of-each-task)); the sage profile on the [sandbox page](docs/guide/sandbox.md#codex) lets `.git` and the network work in the sandbox.

## What to say

| Say | What happens |
| --- | --- |
| `sage mode` | The session becomes your chief of staff. Send your request next. |
| Your request, in your own words | The chief frames a task, asks its product questions in one batch, then brings evidence and a pull request. |
| `show board` | The board in the chat, and on a Mac in the browser too. |
| `show status` | The task states, the agents and what needs you. |
| `autopilot on` / `autopilot off` | Verified pull requests merge by themselves after their clean cycles, or wait for you. Autopilot starts off. `sage mode and autopilot on` turns on both. |
| `arena` in your request | Three designs from different agents, and a judge that combines the best parts ([The arena](docs/guide/how-it-works.md#the-arena)). |
| `sage mode off` | A normal session again. Autopilot goes off too. |
| `sage help` | Every phrase, and whether sage mode and autopilot are on. |

Send each switch phrase alone, as the whole message. Every phrase and its exact rules: [Every phrase](docs/guide/sage-mode.md#every-phrase).

## What you can do

| Job | What you get |
| --- | --- |
| Try an idea before you build it | Ask for a local sample, for example "show me a local sample where I choose pickup or delivery". You get an HTML file on your Mac with sample data; each change that you ask for saves a new file ([Try a local sample](docs/guide/tasks.md#try-a-local-sample)). |
| Watch a screen take shape | On a ui or design task, the agent saves a screenshot and a one-line note at each step, on one progress page for the task. In Claude Code, the chief sends the page, so it opens in the Claude app on your phone. To steer, answer the note ([How the chief writes to you](docs/guide/questions.md#how-the-chief-writes-to-you)). |
| Set how many agents run | One limit, `max_agents` (40 by default), counts the sage agents of all projects on your Mac, in Claude Code and Codex together. When the Mac is full, the next run waits in a queue ([Agents, limits and settings](docs/guide/limits.md)). |
| Protect your settings and logbook | Ask the chief "what are the sandbox entries?" for the lines that close 17 protected places (the logbook, `~/.claude`, `~/.codex`, `~/.ssh`, the git settings and the shell start files) in the OS sandbox of each provider, and "prove the sandbox" to run the probe. In Claude Code, keep the sandbox off for now: with it on, agents cannot add a worktree or commit ([What the Claude sandbox breaks today](docs/guide/sandbox.md#what-the-claude-sandbox-breaks-today)). |
| Work on a cloud | On a task that deploys to, changes or debugs a cloud, the agents follow the cloud guide: a deploy role with least rights, a spend alert and limit, a plan before each change, and your yes before each deploy. The guide loads only on such a task ([cloud-work](writing/cloud-work.md)). |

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
- **Findings.** A medium or high finding goes to a repair round, and the next full cycle confirms each fix. A low finding goes to a polish list: it never starts a repair round and never blocks a merge.
- **One core.** Claude Code and Codex share the routes, the rules, the logbook and the board, so a Claude chief and a Codex chief can work on one project ([One core for Claude and Codex](docs/guide/how-it-works.md#one-core-for-claude-and-codex)).
- **Rules in code.** The hooks and the state tool hold the rules, and the merge check reads the verdicts ([What the hook does not stop](docs/guide/sandbox.md#what-the-hook-does-not-stop)).
- **Fewer rules, fewer refusals, shorter texts.** In December 2026, sage removed rules that only held agents back, and kept its safety core (the merge check, the clean cycles, no push to main). Measured in each pull request:
  - The start texts of the 12 agent roles are 23% smaller, in bytes (PR 824).
  - Five agent limits became one, `max_agents` (PR 826).
  - Where a rule knows the one right value, sage now fills it in. Of the refusals of leads and chiefs in Claude Code from 14 Nov to 14 Dec, 122 no longer happen (PR 815).
  - Of the 19 file saves of Codex agents that sage refused from 12 to 14 Dec, 18 now pass (PR 804).
  - The user guide went from one page of 1,562 lines to one short page for each job (PR 827).

## The board

The board shows the work of every chief, in the chat and in a browser on your Mac. Send `show board` in a chief's chat: you get a short digest, and a link that opens the board and pairs the browser. A paired browser can answer questions; until you pair, the board only reads.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-dark.png"><img alt="The board in a paired browser, with SAMPLE DATA: a line that says what sage is, then one big sentence with the oldest question and its answer buttons, then one row for each project: what moves, what needs you and what was done in 7 days." src="docs/assets/board-light.png" width="100%"></picture>

**Questions**\
Each question shows its answers, the cost of each and the chief's pick, and in a paired browser you answer it on the board.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/board-question.png"><img alt="The question view, with SAMPLE DATA: the chief's question, two answers with the next step and cost of each, the chief's pick and the Send answer button." src="docs/assets/board-question-light.png" width="100%"></picture>

Also on the board: the Tasks page groups every task by milestone, priority, chief or state; the Agents page shows each chief, its leads and their helpers at work; the Pull requests graph shows which pull request waits for which; the reader opens what the agents made. Watch the [full tour of the board](docs/assets/board-tour.mp4) (MP4, 53 seconds, sample data), or read the [board guide](docs/guide/board.md).

## Learn more

- [Learn sage in 5 minutes](docs/guide/learn-sage.md): one small task, from your first message to a merged pull request.
- [The user guide](docs/README.md), one short page for each job: [install and update](docs/guide/install.md), [sage mode and the phrases](docs/guide/sage-mode.md), [answer the chief](docs/guide/questions.md), [autopilot and merges](docs/guide/autopilot.md), [tasks and milestones](docs/guide/tasks.md), [agents, limits and settings](docs/guide/limits.md), [shared logbooks](docs/guide/shared-logbooks.md), [the sandbox](docs/guide/sandbox.md), [sage in Codex](docs/guide/codex.md), the [reference](docs/guide/reference.md) and [troubleshooting](docs/guide/troubleshooting.md). Also [Team review on GitHub](docs/guide/team-review.md), [Concepts](docs/guide/concepts.md), [principles](docs/guide/principles.md) and the [FAQ](docs/guide/faq.md).
- [Eval results](docs/evals/README.md): what sage measured about its own work (speed, reviews, quality, debloat), with the method, the numbers and what changed because of each study.
- [SECURITY.md](SECURITY.md): how to report a vulnerability, and the known limits ([in Codex](docs/guide/codex.md#known-limits-in-codex)). The [board server](docs/guide/board.md#the-board-server) and [Remote Control](docs/guide/remote-control.md) (sessions from your phone) need macOS.
- [What's new](https://github.com/erickb336/sage-stack/releases): the release notes.

## Credits and licence

Built on [pstack](https://github.com/cursor/plugins/tree/main/pstack) and poteto mode by [Lauren Tan (poteto)](https://github.com/poteto). The name nods to Sage Mode in *Naruto*; the drawings are original ([all credits](docs/guide/faq.md#credits)). MIT licence ([LICENSE](LICENSE)); pstack's text keeps [its MIT licence](principles/LICENSE-pstack).
