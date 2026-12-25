# Agents, limits and settings

This page tells you how many agents sage runs, the limits that you can set, and the other settings of a project. To change a setting, ask the chief.

## The agents of a task

Each task with a build gets one lead. The lead runs the build, the reviews, QA and the repair rounds with its helpers, and gives the chief one report, so the chat shows a few lines for each pull request. An investigation has no pull request, so it runs without a lead.

Who starts the agents, in Claude Code and in Codex:

- **The chief** starts each lead. It also starts the agents that work outside a lead's team: the designer, the PE, the agents of an arena, and the two agents of an investigation.
- **A lead** starts its helpers: the implementer, the reviewers and QA.
- **The other agents** start no agent.

## The limits

<!-- The limits table comes from the code (scripts/guide-tables.mjs): change the code, then run npm run build. -->

Settings: ask the chief, which runs `sage config <key>=<n>`. A value outside the range is refused. In Codex, `max_agents` has its own rule ([The agent limit](#the-agent-limit)).

| Setting | Default | Range | What it counts |
| --- | --- | --- | --- |
| `max_agents` | 40 | 1 to 50 | The sage agents that run at once on this Mac, for all projects: leads and helpers count, chiefs do not. |
| `cycles.small` | 1 | 1 to 10 | The clean cycles before a tiny, small or fix task merges. |
| `cycles.large` | 2 | 2 to 10 | The clean cycles before a large task merges. |
| `cycles.risk` | 2 | 2 to 10 | The clean cycles before a task with a risk flag merges. |
| `max_rounds` | 3 | 1 to 10 | The repair rounds of a task before it is held. |
| `arena` | 3 | 1 to 50 | The candidates of an arena. |

Fixed limits: only a change of the code changes them.

| Limit | Value |
| --- | --- |
| Repair rounds that the chief gives itself on autopilot | up to round 5 |
| Time for an admitted run's agent to start | 10 minutes |
| sage's deadline for one hook call in Claude Code | 8 s of the host's 10 s |
| sage's deadline for one hook call in Codex | 24 s of the host's 30 s |

<!-- The end of the limits table. -->

## The agent limit

`max_agents` is one count for all projects on this Mac, in Claude Code and in Codex. It is in the `config.json` of the shared root (`~/.sage`).

- When the Mac runs as many sage agents as the limit, the next run waits in a queue, for example `R12 is queued, place 2`. A run that ends admits the oldest queued run.
- **To change the limit in Claude Code,** ask the chief of any project, for example "set max_agents to 30". It can raise or lower the limit. A lower value stops no running agent: it only holds the next one.
- **To raise the limit in Codex,** send the raise phrase alone, in a project with a [shared logbook](shared-logbooks.md) ([Every phrase](sage-mode.md#every-phrase)). The curly apostrophe of a phone keyboard counts too. When sage refuses the message, the answer says what was wrong and what to do.
- **To lower the limit from Codex,** there is no way today: a chief in Codex can only raise it. Ask a chief in Claude Code. The new value then counts in Codex too.
- A run that shows "running" holds a place until it ends. When its session closed and nothing ended the run, a chief of that project ends it.
- Two kinds of runs hold no place: a run from before this Mac's last start, and a run of an archived project. An agent that still works when you archive its project finishes its run, and it does not count.
- After a restart of this Mac, a lead that goes on counts again from its first write in a shared logbook, and another agent that goes on does not count.
- The line of a queued run names the other projects that hold places. After them, it names the projects with runs that do not count, so that a chief can end those runs.
- Codex has a thread limit of its own. At startup, sage tells you when it is below `max_agents` ([What you need](codex.md#what-you-need)).

## The models

The model of an agent depends on its work and on the size of the task. The defaults in Claude Code:

| Work | Model |
| --- | --- |
| The UX review of each task | Sonnet |
| The build, the code review and the QA of a tiny task | Sonnet |
| The QA of a small task | Sonnet |
| The candidates of an [arena](how-it-works.md#the-arena) | Opus for the first, Sonnet for the second and the third, then Opus again |
| The other designs, PE checks, builds, reviews and QA, and the arena's judge | Opus |
| A lead, an investigation and its evidence review | The model of your session |

To change a default, ask the chief, for example `sage config model.qa.small=opus`. The keys are `model.<role>`, `model.<role>.<size>` and `model.<role>.risk` (for a task with a risk flag), and `arena_models` for the candidates. No key sets the model of a lead or of an investigation.

In Codex, every agent runs on the session's model. There, the same keys set the reasoning effort in place of the model ([Model keys in Codex](codex.md#model-keys-in-codex)).

## The settings of a project

Ask the chief to set these. They are in the project's logbook, so they hold for every chief of the project.

| Setting | What it does |
| --- | --- |
| `name="<name>"` | The project's name on the board. |
| `archived=yes` or `no` | Archives or restores the project ([Archive a project](board.md#archive-a-project)). |
| `start=sage-mode` or `normal` | Starts each new session in sage mode, or not ([Start every session in sage mode](sage-mode.md#start-every-session-in-sage-mode)). |
| `commit_email=` and `commit_name=` | The commit identity of the agents ([The commit identity of agents](autopilot.md#the-commit-identity-of-agents)). |
| `team_review=yes` or `no` | Holds each merge until a teammate approves it on GitHub ([Team review on GitHub](team-review.md)). |
| `docs_paths=<globs>` | More paths that count as documentation ([What a merge needs](autopilot.md#what-a-merge-needs)). |
| `lint_offer=never` or `ask` | Turns the lint offer off or on ([The lint offer](questions.md#the-lint-offer)). |
| `stable=yes` or `no` | Moves the project's `stable` branch only past reviewed changes ([The stable branch](how-it-works.md#where-you-get-sage-the-stable-branch)). |
| `tests=mac` or `github` | Where the project's full tests run ([The team](how-it-works.md#the-team)): on your Mac, or on GitHub when the project has CI. GitHub is the default. |

GitHub runs the tests of a public project for free, and a private project has a free amount each month. When that amount is used up, the chief sets `tests=mac` and tells you. The setting changes nothing on GitHub: the chief turns the test workflows there off or on only when you say so.

## Standing orders

The standing orders are short rules for a project that every agent reads before it starts. Each order has a number that never changes.

To add, retire or change an order, ask the chief in your own words, for example "retire order 12, order 40 replaces it". The chief can add an order for some roles only, or for the chief only, so that each agent reads less. What you like in a design is an order for the designer ([Your taste page](questions.md#your-taste-page)).
