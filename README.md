# sage-stack

**sage-stack is a multi-agent development stack for Claude Code and Codex: a team of agents builds, reviews and proves your work, and you review results instead of code.** What you get: each change as a pull request with its evidence (tests, reviews and QA), questions only about the product, and [one board](#the-board) for all the work.

<a href="docs/assets/loop-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/loop-dark.svg">
  <img alt="How sage works: you send a request to the chief of staff, which briefs the team and keeps the logbook. For each pull request, one lead runs the build with its tests and CI, the reviews and QA; findings and QA failures go back to the build. A clean result becomes a pull request. The outer loop seals each lesson." src="docs/assets/loop-light.svg" width="100%">
</picture>
</a>

<p align="center"><a href="https://github.com/erickb336/sage-stack/actions/workflows/check.yml"><img alt="checks" src="https://github.com/erickb336/sage-stack/actions/workflows/check.yml/badge.svg"></a> <a href="LICENSE"><img alt="licence" src="https://img.shields.io/github/license/erickb336/sage-stack"></a></p>

**Status:** early, used every day by its author to build sage-stack itself. It supports Claude Code and, newer, Codex (the CLI and the desktop app; [sage in Codex](docs/guide/codex.md)). Tested on macOS, and in CI on Ubuntu (Linux); Windows is not supported.

Start with the [Quick start](#quick-start). Then follow one task from start to merge in [Learn sage in 5 minutes](docs/guide/learn-sage.md).

## How sage works

1. **You ask.** You turn on sage mode, and the session becomes your chief of staff. You say what you want, in your own words.
2. **The chief frames it.** It writes one task, or a milestone of tasks, in the logbook (its local record of the work), and asks you only the product questions, each with a recommendation.
3. **Agents do the work.** They design, build, review and test each task, and each builder has its own git worktree. More: [How sage works](docs/guide/how-it-works.md).
4. **You get the result:** a pull request with its evidence. You merge it, or autopilot merges it after its clean cycles. A **cycle** is one full set of fresh reviews and QA on one commit; it is clean when nothing needs a repair.

## Quick start

For Claude Code. For Codex, see [In Codex](#in-codex) below. Before you start:

- Install Claude Code v2.1.295 or later and sign in, with a Claude plan or API credits ([install Claude Code](https://code.claude.com/docs/en/setup)). With an older version, a sage hook that fails or times out does not block a shell command ([Install](docs/guide/install.md#install)).
- Install Node.js 20.19 or later (or 22.12 or later on Node 22; CI runs the tests on Node 24), git and `gh`, and log in to `gh` (`gh auth login`). sage uses `gh` and your project's GitHub remote for pull requests; without a remote, work stops at a verified branch.
- Know the cost: each agent is its own run. In a dry run of October 2026, one small fix with a security risk took 15 runs, about $2.60 at API prices ([FAQ](docs/guide/faq.md#faq)).

1. Install sage, in a terminal:
   ```sh
   claude plugin marketplace add erickb336/sage-stack
   ```
   ```sh
   claude plugin install sage@sage
   ```
   You see `Successfully installed plugin: sage@sage (scope: user)`.
2. Start a new session in a project folder: run `claude`. A session that was already open does not get sage.
3. Send the words below as a message of their own, with no other words:
   ```text
   sage mode
   ```
   You see: the chief says that sage mode is on, and waits for your request.
4. Say what you want in the next message, for example `Fix the crash on an empty search.`
   You see: the chief frames the task, asks its product questions in one batch, then brings evidence and a pull request.

You install from sage's `stable` branch, which gets a change only after its reviews are clean ([how](docs/guide/how-it-works.md#where-you-get-sage-the-stable-branch)). sage never updates on its own: at a quiet moment, when no agent runs, follow [Update](docs/guide/install.md#update), then start a new session. See also [Stop work](docs/guide/sage-mode.md#stop-work) and [Uninstall](docs/guide/install.md#uninstall).

### In Codex

The same phrases, logbook and board work in Codex. You need Codex 0.164 or later and its CLI (also for the desktop app), a multi-agent v2 model for the chief and its agents, the same Node.js versions as above, `gh` logged in, and a GitHub remote for the project ([What you need](docs/guide/codex.md#what-you-need)).

1. Add the sage marketplace and install sage, in a terminal. To update later, see [Update and remove](docs/guide/codex.md#update-and-remove):
   ```sh
   codex plugin marketplace add https://github.com/erickb336/sage-stack.git
   ```
   ```sh
   codex plugin add sage@sage
   ```
2. Install sage's hooks once on each computer with the plugin's `hooks install` command, then run `codex` in a project folder and choose **Trust all and continue** at the "Hooks need review" screen ([Install](docs/guide/codex.md#install), step 3). Without that trust, no sage hook runs, so do the [gate check](docs/guide/codex.md#check-that-the-sage-gate-runs).
3. Send `sage mode` alone, then your request. By default, Codex asks you at least 5 times in each small task, for example before a commit and a push ([The approval prompts](docs/guide/codex.md#the-approval-prompts-of-each-task)). With the sage profile from the [sandbox page](docs/guide/sandbox.md#codex), `.git` and the network work in the sandbox, but `git push -u` still asks.

## What to say

| Say | What happens |
| --- | --- |
| `sage mode` | The session becomes your chief of staff. Send your request next. |
| Your request, in your own words | The chief frames a task, asks its product questions, then brings a pull request with its evidence. |
| `show board` | The board in the chat, and on a Mac in the browser too. |
| `show status` | The task states, the agents and what needs you. |
| `autopilot on` / `autopilot off` | Verified pull requests merge by themselves after their clean cycles, or wait for you. Autopilot starts off. `sage mode and autopilot on` turns on both. |
| `arena` in your request | Three designs from different agents, and a judge that combines the best parts ([The arena](docs/guide/how-it-works.md#the-arena)). |
| "Take T12 now" | This session takes task T12, also from another session, in a project with a [shared logbook](docs/guide/shared-logbooks.md). The agents on T12 end; its branch, pull request and reviews stay. |
| `sage mode off` | A normal session again. Autopilot goes off too. |
| `sage help` | Every phrase, and whether sage mode and autopilot are on. |

Send each switch phrase alone, as the whole message. The exact rules: [Every phrase](docs/guide/sage-mode.md#every-phrase).

## What you can do

| Job | What you get |
| --- | --- |
| Work in more than one session | With a shared logbook, all sessions of a project, in Claude Code and in Codex, work from one list of tasks. A free session takes the next task itself (one of priority P2 or P3 that did not start waits for your word), and when a session stops, another one can take its tasks. To get one, say "Move this project to a shared logbook": the chief shows a preview and asks you once ([Shared logbooks](docs/guide/shared-logbooks.md)). |
| Try an idea before you build it | In a project with a shared logbook, ask for a local sample, for example "show me a local sample where I choose pickup or delivery". You get an HTML file with sample data on your Mac ([Try a local sample](docs/guide/tasks.md#try-a-local-sample)). |
| Watch a screen take shape | On a screen or design task, the agent saves a screenshot and a one-line note at each step. The chief links you to the task's progress page, which shows them. To steer, answer the note ([How the chief writes to you](docs/guide/questions.md#how-the-chief-writes-to-you)). |
| Set how many agents run | One limit, `max_agents` (40 by default), counts the sage agents of all projects on your Mac, in both apps together. At the limit, the next agent waits in a queue ([Agents, limits and settings](docs/guide/limits.md)). |
| Choose where the full tests run | GitHub runs them when your project has CI, and each agent reads that one result. To save the GitHub minutes of a private project, say "Run this project's tests on my Mac, and turn off its test workflows on GitHub". The first step alone saves no minutes ([The settings of a project](docs/guide/limits.md#the-settings-of-a-project)). |
| Limit where commands can write | The sandbox of the operating system holds an agent's command to the folders that you allow, with a few known gaps. In Codex, you turn it on with the steps of the [sandbox page](docs/guide/sandbox.md#codex). In Claude Code, keep it off for now: with it on, agents cannot add a worktree or commit ([why](docs/guide/sandbox.md#what-the-claude-sandbox-breaks-today)). |
| Work on a cloud | Agents follow a [cloud guide](writing/cloud-work.md): a spend limit, few rights, a plan for each change, and your yes before a live deploy (with full access, not for a restart or one-version rollback). |

## Why "sage"?

<a href="docs/assets/hero-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
  <img alt="sage: your chief of staff for Claude Code and Codex. A hooded toad sage, the chief of staff, meditates in a misty mountain world, with its team on a loop: designer, PE, implementer, arena judge, code reviewer, security reviewer, UX reviewer and QA." src="docs/assets/hero-light.svg" width="100%">
</picture>
</a>

In *Naruto*, a sage stays still to gather natural energy, and sees more than in normal combat. sage mode works the same way:

- **It stays still.** The chief of staff changes no files.
- **It gathers energy.** Many agents work in parallel.
- **It sees the whole.** It keeps the logbook, groups the tasks of one goal into a milestone, and gives a mistake that comes back a lasting fix.

## Under the hood

- **Two loops.** The inner loop turns a request into a verified pull request. The outer loop [seals the lesson](docs/guide/concepts.md): a mistake that comes back twice gets a lasting fix at the highest level that works.
- **The chief** runs the design and the PE check (principal engineer), keeps the logbook, and merges when autopilot is on.
- **One lead for each pull request** runs the build, the reviews, QA and the repairs, with up to 9 helpers at once.
- **Each task** has a priority, P0 to P3, and the least route for its size: a tiny task needs only its build and its checks, and a risk flag (such as money or secrets) adds the security review. The chief merges only when the merge check finds the tests and the cycles clean on the last commit.
- **Findings.** A medium or high finding goes to a repair round, and the next full cycle confirms each fix. A low finding goes to a polish list: it never starts a repair round and never blocks a merge.
- **One core.** Claude Code and Codex share the routes, the rules, the logbook and the board, so a Claude chief and a Codex chief can work on one project ([One core for Claude and Codex](docs/guide/how-it-works.md#one-core-for-claude-and-codex)).
- **Four hard rules.** In sage mode, the hooks refuse four things: a change of your settings or a read of common credential files in your home folder; a push to main or a merge by an agent; a command that destroys other work of the project; and an agent's act that needs your yes, such as a first upload ([The four hard rules](docs/guide/how-it-works.md#the-four-hard-rules)). The rest is guidance that each agent reads at its start.
- **What the hooks do not stop.** They read the plain form of a command, to catch mistakes, and are not a sandbox: a script, or an agent that acts against its brief on purpose, can pass them. They also do not stop a read of a project's `.env` file ([known limits](SECURITY.md#known-limits)).

## The board

The board shows the work of every chief, in the chat and in a browser on your Mac. Send `show board` in a chief's chat: you get a short digest, and a link that opens the board and pairs the browser. A paired browser can answer questions; until you pair, the board only reads.

<img alt="The page Now of the board, with SAMPLE DATA: your work now, the oldest question with its answer buttons, the projects, and what you got today." src="docs/assets/board-light.png#gh-light-mode-only" width="100%">
<img alt="The page Now of the board, with SAMPLE DATA: your work now, the oldest question with its answer buttons, the projects, and what you got today." src="docs/assets/board-dark.png#gh-dark-mode-only" width="100%">

**Questions**\
Each question shows its answers, the cost of each and the chief's pick.

<img alt="The question view, with SAMPLE DATA: two answers, the cost of each and the chief's pick." src="docs/assets/board-question-light.png#gh-light-mode-only" width="100%">
<img alt="The question view, with SAMPLE DATA: two answers, the cost of each and the chief's pick." src="docs/assets/board-question.png#gh-dark-mode-only" width="100%">

Also on the board: every task by milestone, priority, chief or state; each chief, its leads and their helpers at work; a graph of which pull request waits for which; and the pages that the agents made. Watch the [full tour of the board](docs/assets/board-tour.mp4) (MP4, 53 seconds, sample data), or read the [board guide](docs/guide/board.md).

## Learn more

- [Learn sage in 5 minutes](docs/guide/learn-sage.md): one small task, from your first message to a merged pull request.
- [The user guide](docs/README.md), one short page for each job. Start with [sage mode and the phrases](docs/guide/sage-mode.md), [answer the chief](docs/guide/questions.md), [autopilot and merges](docs/guide/autopilot.md), [Concepts](docs/guide/concepts.md) (sage's words), the [FAQ](docs/guide/faq.md) and [troubleshooting](docs/guide/troubleshooting.md).
- [Eval results](docs/evals/README.md): what sage measured about its own work (speed, cost, reviews), and what each study changed.
- [SECURITY.md](SECURITY.md): how to report a vulnerability, and the known limits ([in Codex](docs/guide/codex.md#known-limits-in-codex)). [Remote Control](docs/guide/remote-control.md): follow and start Claude Code sessions from your phone (its server part needs macOS).
- What's new: each [merged pull request](https://github.com/erickb336/sage-stack/pulls?q=is%3Apr+is%3Amerged) says what it changed for users. Release notes go on the [releases page](https://github.com/erickb336/sage-stack/releases).

## Credits and licence

Built on [pstack](https://github.com/cursor/plugins/tree/main/pstack) and poteto mode by [Lauren Tan (poteto)](https://github.com/poteto). The name nods to Sage Mode in *Naruto*; the drawings are original ([all credits](docs/guide/faq.md#credits)). MIT licence ([LICENSE](LICENSE)); pstack's text keeps [its MIT licence](principles/LICENSE-pstack).
