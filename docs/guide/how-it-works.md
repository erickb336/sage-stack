# How sage works

This page shows the parts of sage and how a request becomes a verified pull request: the two loops, the team, the routes, a task's life and the arena.

<a href="../assets/loop-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/loop-dark.svg">
  <img alt="How sage works: you send a request to the chief of staff, which briefs the team and keeps the logbook. The chief runs the design and the PE check. For each pull request, one lead runs the build with its tests and CI, the reviews and QA; findings and QA failures go back to the build. A clean result becomes a pull request; a docs-only pull request needs only CI. The outer loop seals each lesson." src="../assets/loop-light.svg" width="100%">
</picture>
</a>

There are two loops:

- **The inner loop** turns a request into verified work: the chief runs the design and the PE check, and one lead for each pull request runs the build, the reviews and QA. Findings go back to the build. A clean result becomes a pull request.
- **The outer loop** [seals the lesson](concepts.md): it gives a mistake that comes back twice a lasting fix at the highest level that works: the architecture, a type, a check whose error names the fix, a test, and a written rule last. Each sealed lesson makes [the dojo](concepts.md) stronger.

<a href="../assets/tip-seal-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/tip-seal-dark.svg">
  <img alt="The toad sage's tip: seal the lesson. Give a mistake that comes back twice a lasting fix, at the highest level that works: the architecture, a type, a check whose error names the fix, a test, and a written rule last. Prove that each new check fails on the past mistake. That is how the dojo gets stronger." src="../assets/tip-seal-light.svg" width="100%">
</picture>
</a>

The state lives in the logbook: plain files in `~/.claude/sage/<project>-<hash>/`. It holds the tasks, the agent runs, the findings, the verdicts, your answers and the decision trail. So you can leave, and a new session on the same Mac continues the work; from a phone, follow it with Remote Control.

## One core for Claude and Codex

sage is one shared core with two thin adapters. The routes, the shared rules, the logbook, the merge check and the board are shared code, the same in both plugins. Each plugin adds what its app needs: its hooks (Claude's hook also holds some rules of its own), and agents (Claude Code) or tools (Codex).

So a Claude chief and a Codex chief can work on one project, and one board shows them both. Until you link or move the project to a shared logbook, each provider keeps its own logbook for it.

<a href="../assets/shared-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/shared-dark.svg">
  <img alt="One shared core, two thin adapters: the Claude Code plugin adds its hooks, agents and skills, and the Codex plugin its hooks, MCP tools and skills. Both use the same shared code, sage-core (the routes, the roles, the shared rules and the merge check) and the board. After a link or a move, both write one shared logbook for each project." src="../assets/shared-light.svg" width="100%">
</picture>
</a>

## The four hard rules

In sage mode, four rules hold for the chief and for every agent, in Claude Code and in Codex. One core module (`packages/sage-core/hard-rules.mjs`) holds them, and the hooks of both providers call it. The hooks check the shell, the file tools and the terminal MCP tools: no hook checks another MCP tool.

Each refusal by a hard rule starts with `hard rule <n>` and gives the way forward. Everything else is guidance, on one page that every agent reads at its start: `core/references/working-rules.md` in each plugin. So an agent can run a script, stop a process that it started or push after a commit in one line.

An answer with no rule number is not a hard rule. Examples:

- a start that the record cannot take, such as a run that waits in the queue: the hook gives the command to run;
- a report with a missing field: it goes back once;
- in Claude Code, the end of a lead while its helper still runs: the hook gives the command that waits for the helper;
- in Claude Code, a file change by a lead: its implementer changes the files (a [builder](#a-builder-a-trial) may, in its own task's worktree);
- in Codex, a sage tool that writes, for an agent whose role may not use it;
- in Claude Code, a state tool write that names another chief: the hook gives the session's own chief;
- a call that the hook could not read.

| Rule | What the hooks refuse | Who it binds |
| --- | --- | --- |
| 1. Your settings and credentials | A write into a protected place: the 17 places of the sandbox table (`sage sandbox entries`), `~/.config/gh`, the board's state, Claude's and Codex's settings and credential files, the sage plugin's folder, and the project's `.codex` folder and `.claude/settings*.json`. A read of a credential place: `~/.ssh`, `~/.aws`, `~/.netrc`, `~/.npmrc`, `~/.docker/config.json`, `~/.gnupg`, `~/.git-credentials`, `~/.kube/config`, `~/.config/gh/hosts.yml`, `~/.claude.json`, `~/.claude/.credentials.json`, `~/.claude/settings*.json`, `~/.codex/auth.json`, `~/.codex/config.toml` and the board's state (`board.json`, `state/` and its temporary `.board-*.json` files; `board.log` stays readable, and the board's own command may name its config with `--config`). | Everyone |
| 2. Main and the merge | A push to main, a force-push, a merge by an agent, and the gh forms that merge or move a branch (`gh api -X PUT .../merge`, `gh api -X PATCH .../refs/heads/main`). An agent's verdict, unless it is the task's lead. The move of stable. | Everyone for a push; agents for the rest. The chief's `gh pr merge` needs the merge check, but no hook stops its merge through `gh api` |
| 3. No destroyed work | A removal or a move of the project's checkout, of a git folder (`.git`, which holds the history; one file in it, such as `index.lock`, may go), of the sage worktrees folder, of a pages folder or of a worktree that is not your own; a removal of a folder tree in the project's checkout; `git reset --hard`, `git clean`, `git checkout <path>` (with or without `--`), `git restore` and `git rm -f` in a checkout that is not your own, or in a folder that the hook cannot read (a variable, a `$(…)`, `cd -`); `git stash drop` and `git stash clear`; and, for agents, a kill by a name or a pattern (`pkill`, `killall`, `kill-port`, `fkill`, `launchctl`). | Everyone, in a place that is not their own |
| 4. Your yes | The first upload of a blank repository, the move of its default branch, gh publishing forms, a message to the session's main thread in Codex, `codex resume`, `fork` and `queue`, and the state tool's forms that record your words (gate answers, config, moves). | Agents. The chief asks you first (in Codex, it gives you the command to run). In Codex, no thread sends to the main thread |

Each role has its own place. Rule 3 refuses no work there when the hook can read the folder, so write it out: `git -C <the folder> …`.

| Role | Own place |
| --- | --- |
| Chief and lead | the temp folder (`/tmp` and `TMPDIR`), the chief's memory folder, and the chief's plan files of Claude Code (`~/.claude/plans/*.md`). A [builder](#a-builder-a-trial) also owns its task's worktree |
| Implementer | its task's worktrees (a branch of its task, by the state tool's branch rule) and its run's scratch folder. The linked worktree where the session is open counts only on its run's branch, with a detached HEAD, or when the hook does not know its task. On another branch, it is yours |
| Designer and arena judge | the worktree of its run's branch, or, when the hook does not know that branch, the linked worktree that it works in; and its run's scratch folder. Another candidate's worktree is not its own |
| Other agents | the run's scratch folder in the temp folder (`<scratch>/<run id>/`), with its worktrees, and a detached review copy |

Rule 3 protects the project, its worktrees and the pages. It does not protect every folder on your Mac: `rm -rf ~/Documents/x` passes.

Rule 1 checks the place that a command writes or reads, never a name in its text. So the state tool and the sage plugin's references under `~/.claude/plugins` and `~/.codex/plugins`, the chief's memory and the logbook's files stay readable.

A command on the whole home folder (for example `chmod -R u+w ~`) is refused, and the refusal names the home folder. A copy or an unpack into it is refused only when the command names the settings file (`cp x ~/.zshrc`, not `cp .zshrc ~/`). The logbook is one row of the places table: only the state tool writes it.

A refused command keeps one row in the logbook's `refusals.jsonl`: the rule, the hard rule's number, and the first program word of the command (for example `rm`), with no other word of it. In Claude Code, a file write fails closed: when the hook does not answer, Claude Code refuses the write.

## The team

| Agent | What it does |
| --- | --- |
| **Chief of staff** | Frames the work, picks routes, writes briefs, records results, asks you the questions |
| **Lead** | Runs one task's pull request from the build to its clean cycles, with its own implementer, reviewers and QA |
| **Designer** | One [design page](questions.md#a-design-question) in the standard format: the story, diagrams, links to the products and real apps that it learns from, the first visit first with a marked example in it, every state with sample data, and your choices. Before it draws, it looks at pictures of one strong product |
| **PE** (principal engineer) | Checks a plan or a design before the build: feasibility, data, risks, cost |
| **Implementer** | Builds one task, runs the checks, opens the pull request, repairs findings. For an interactive part with no design, it first looks for an idea in recordings of real apps |
| **Code reviewer** | Correctness, data safety, regressions, tests; uses the implementer's test evidence |
| **Security reviewer** | Input at the boundaries, injection, secrets, access; uses the implementer's test evidence |
| **UX reviewer** | The flow, the states, the copy and accessibility, and [how each changed screen looks](#the-look-check) |
| **QA** | Uses the implementer's test evidence, runs the real app, walks each changed flow as a person on a real project and reports each stuck point, and tries to break it |
| **Arena judge** | Scores an arena's candidates and grafts the best parts into one |
| **Investigate** | Gathers the evidence for a question with read commands, and writes its research page |
| **Evidence review** | Checks each claim of an investigation against its evidence, as a different agent |

The full tests of a project run in one place: on GitHub, or on your Mac when the project has no CI or when you choose it. When they run on GitHub, your Mac runs the tests of the changed code, the tests that CI leaves out, and the checks in a browser or a simulator. When they run on your Mac, one agent runs them once for a commit, and the others read that result.

To choose, tell the chief, for example "Run this project's tests on my Mac" or "Run this project's tests on GitHub" ([the `tests` setting](limits.md#the-settings-of-a-project)).

Which agents write, and where:

- The implementer and the arena judge change files, each in its own git worktree. The judge writes the final version on its own new branch.
- A designer in an arena works the same way, on its own branch. A designer outside an arena writes only its design page, in the task's pages folder, so its run needs no branch.
- The investigate agent writes only its research page, in the task's pages folder.
- The others change no files. One exception is on trial: [a builder](#a-builder-a-trial).

Only one agent writes on a branch at a time. Reviewers start fresh, so they don't share the builder's blind spots.

A lead runs up to 9 helpers at once. This Mac runs at most 40 sage agents at once by default (`max_agents`), for all projects, in Claude Code and Codex together, and a lead counts as an agent. When the Mac is full, `run add` queues the next run until a place frees.

How the lead and the models work: see [Agents, limits and settings](limits.md).

### A builder (a trial)

A builder is a lead that builds its task itself, with no implementer. A fresh code reviewer and a fresh QA still check each version. Every other task keeps the way above: its lead changes no files.

- **To mark a task:** the chief that has it writes one line in its decision trail before the lead starts: `sage log T12 "trial T10 arm trial" --why "the builder trial"`. T10 is the task of the trial.
- **What the lead's brief says:** that this is the builder trial. Without these words, the lead starts an implementer, also on a marked task. The brief also gives the text for the code reviewer and for QA, which the builder copies word for word.
- **To take the mark off:** the same line with `arm base`.
- **What the mark allows:** the lead changes files only in a linked worktree on its task's branch, and in its run's scratch folder.
- **Where it works:** in Claude Code, on a [shared logbook](shared-logbooks.md).

### The look check

Before a changed screen merges, a reviewer answers four questions about how it looks. It answers them on pictures of the screen, at the sizes that the product supports (phone, computer or both), with real photos loaded.

| Question | It is "no" when, for example |
| --- | --- |
| **Whole:** is each picture, tile and word whole? | There are bars beside a photo, or a word breaks in the middle. A drawing on an empty page is no fault. |
| **Result:** does the first visit, and each main tab of an app, show a result or a marked example? | A new user sees only "Add your first recipe". |
| **One main thing:** does one thing stand out when the screen is 200 pixels wide? | Three boxes are equally loud. |
| **User's words:** is each line about the user's own things? | A line says "4 jobs in the queue". |

- **Who answers:** the UX reviewer. When the task has no UX review, QA answers. A tiny task and a fix have neither, so nobody answers for them; for a fix that changes a screen, the chief adds QA.
- **At a "no":** it is a medium finding, so the screen is repaired before the merge. A "no" to the last question on an inner page is only noted, as a low finding.
- **Other matters of taste:** reviewers do not report them.
- **After a repair:** a task that needs 2 clean cycles first gets a UX review of only the changed screens. A fresh, full UX review always checks the final version of such a task. When the task has no UX review, QA answers the four questions again.

A new logbook starts with a standing order that allows this. An older logbook keeps its order that says "not style": ask the chief to replace it.

## Routes

Each task gets the least route for its size. The chief can add steps, and remove only one: the UX review of a large task whose kind is not ui or design, with a reason that the decision trail keeps (`sage task <T> set drop=ux-review --why "<reason>"`). The size stays, so the task still needs its 2 clean cycles, and its design, your design approval, the PE check, the security review, the code review and QA stay.

When the chief sees later that a task needs more, it adds the step or raises the size, also with a reason in the decision trail:

- **One more check:** `sage task <T> set add=ux-review --why "<reason>"`. A review or QA can join until the task is verified, and the task then merges only with its clean result. A design, a PE check or an arena can join only before the build starts.
- **A larger size:** `sage task <T> set size=large --why "<reason>"`, only while the task is framed. The task gets the route of its new size and keeps the steps that the chief added.

<a href="../assets/routes-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/routes-dark.svg">
  <img alt="Routes by size. Tiny: build. Small: build, code review, QA. Fix: build, code review. Large: design, PE check, your approval, build, code review, security review, UX review, QA. Investigate: gather evidence, evidence review, a proposal to you. A risk flag adds the security review to every size except investigate. An arena on a tiny task adds the code review. A docs-only pull request needs only its checks. The chief may drop the UX review of a large task that is not a screen or a design." src="../assets/routes-light.svg" width="100%">
</picture>
</a>

A large task's design goes to you after the PE check. It waits for your approval when it changes what you see or data that you keep. An internal shape goes ahead as recommended when you do not answer.

**An eval publishes its page.** An investigation that measures sage itself is of kind eval: a new eval, a rerun, the score of a replay or the result of a trial. Its result counts only when the [eval pages](../evals/README.md) show it. So the state tool refuses its move to concluded until a pull request that adds or changes its page under `docs/evals/` is open or merged and names the task:

- The chief concludes with the number of that pull request (`sage task <T> set state=concluded page=<n>`), and the state tool reads the pull request on GitHub.
- When GitHub cannot answer, the move is refused, with the command to run again. It never passes without the check.
- A task with a build takes no kind eval: the build is its own task.

### The fix route

sage picks this route when something that worked now fails: you name an error, or a check fails. An obvious fix can be tiny. New behaviour takes the small or the large route.

1. **One agent fixes.** It makes the failure happen with a command that anyone can run again. It finds the cause, commits a test that fails, and then commits the fix.
2. **One other agent proves it.** It runs the test on the commit before the fix, where it fails, and on the fix, where it passes. It also looks for other cases of the same fault.

A risk flag adds the security review and a second clean cycle. The chief adds QA when the fix changes a screen. The merge follows the same rules as any task.

What you hear:

- **Fixed:** what was broken, the cause, and the proof: the new test failed before and passes now.
- **No fault in our code:** for example an expired certificate, or a setting on your Mac, with the steps for you. Nothing merges: the task ends concluded, after a second agent checked the evidence.
- **We could not make it fail:** what we tried. This also ends concluded, after the same check.
- **It came back:** the chief records each fault as its kind and its place, such as "timing: board browser tests". When another task had the same fault in the last 60 days, sage names it, and the chief proposes one lasting fix. The fix in progress does not wait for your answer.

## A task's life

<a href="../assets/lifecycle-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/lifecycle-dark.svg">
  <img alt="A task's states: framed, briefed, building, reviewing, verifying, verified, merged. A task with a design goes from framed to designing and awaiting you, then to briefed after your answer. A product question moves a building task to held until your answer; replan goes back to briefed. Findings or a QA fail move it to repairing, then back to reviewing: 3 rounds by default, then the task is held. An investigation, or a fix with no change, ends concluded; a verified task can wait in pr-ready for your merge. Verified needs 1 clean cycle; autopilot merges after 1 for a tiny, small or fix task, 2 for a large task or a task with a risk flag. A tiny task or a docs-only pull request needs only its checks. Any task can be abandoned." src="../assets/lifecycle-light.svg" width="100%">
</picture>
</a>

A **cycle** is one full set of fresh reviews and QA on one commit. A new commit starts again from cycle 1.

A task is **verified** after 1 clean cycle. With autopilot on, it **merges** after its clean cycles on the same commit: 1 for a tiny, small or fix task, 2 for a large task or any task with a risk flag.

A cycle whose findings you moved or dismissed, by your answer to the question that names each one, is **cleared**. A large task without a risk flag can count one cleared cycle as its second, next to one fully clean cycle:

- Your answer must be that move or that dismissal, and the chief's move or dismissal names your question.
- A cycle that the chief cleared alone does not count, also when its review then gave a clean verdict, or when the chief first gave the finding a lower severity.
- A finding that the proof check did not reproduce keeps its cycle fully clean.
- A task with a risk flag needs 2 fully clean cycles.

A problem that a review marked for repair holds the merge until a review of a newer commit confirms the repair. A close by hand is not enough.

**The table of moves.** The state tool keeps one table of the moves that a task can make in one step. The picture above is drawn from that table, so it changes with it; it leaves out five moves back: awaiting you to designing, held to briefed, and verifying, verified or pr-ready to reviewing.

| From | One step to |
| --- | --- |
| framed | designing, briefed |
| designing | awaiting you |
| awaiting you | briefed, designing |
| briefed | building |
| building | reviewing, held |
| held | building, briefed |
| reviewing | verifying |
| repairing | reviewing |
| replan | briefed |
| verifying | verified, concluded, reviewing |
| verified | merged, pr-ready, reviewing |
| pr-ready | merged, reviewing |

Abandoned is not a row of the table: the chief stops a task with `state=abandoned` and a reason (`--why`). Your answer "merge as it is" to a hold question is not a row either: it moves a task that its repair rounds held to reviewing or verifying ([A hold question](questions.md#a-hold-question)). Merged is a third exception: a pull request that you merged on GitHub without sage makes its task merged from any state but concluded, also from abandoned ([Autopilot, reviews and merges](autopilot.md)).

**One command walks several steps.** The chief names the state that a task should reach, for example `sage task T12 set state=reviewing`. The state tool walks the shortest path in the table of moves, and each step on the way runs its own check:

- building, merged and concluded: the tasks that it waits for are merged or concluded (the record of a merge that GitHub shows passes without that);
- framed to briefed, on a route with a design step: the chief's reason (see below);
- awaiting you to briefed: your approval of the design;
- verifying and concluded: no finding is open;
- verified: one clean cycle on the head (the full merge check runs at the merge);
- verified: the branch is not the branch of an arena candidate, and the arena step has ended;
- verified, in a project with a GitHub remote: the PR's description has a part under the heading `## What changes for users` ("What changed" and "for you" also count, in any letter case), or the move refuses with the fix (`gh pr edit <n> --body-file <file>`). A PR with no change for users has the heading with one line that says so;
- verified: when `gh` cannot read the description, the move refuses; a `pr=` on a verified task gets the same check;
- concluded: the latest verdict is a clean evidence review, the arena step has ended, and a fix has no pull request.

When a check refuses, nothing changes, and the refusal names the step: "T12 walks briefed → reviewing and stops at briefed → building: …". One decision row keeps the path, for example "walked briefed → building → reviewing".

A walk never passes held, repairing or replan, and it passes pr-ready only as its target. The same state again changes nothing. A lead still moves its task one step at a time.

**One state in each command.** Two `state=` in one command refuse, and nothing changes. Name only the state at the end: the walk does the steps on the way.

**Back moves.** A move back that is one step of the table of moves, such as verifying back to reviewing, needs nothing more. Any other move back, such as designing back to framed, needs the chief's reason (`--why`), and the decision trail keeps it. A task never moves back:

- from held, repairing or replan;
- to a state before briefed, after your approval of its design;
- to framed or designing while your design question is open, so that your answer counts only for the design that you saw. The chief waits for your answer, or asks you for New version, which closes the question and moves the task to designing.

**The design step.** A large task has a design step, and the chief can add one to a task of any size. A move from framed to briefed skips that step, so it needs the chief's reason too, or a walk to your design approval instead.

**Where the reason goes.** `--why` goes only with an abandon, a dropped step, a move back that is not one step of the table of moves, a skip of the design step, or the record of a merge whose pull request comes from no branch of the task. On a plain walk, such as briefed to reviewing, `--why` refuses, so that no decision row keeps a reason that nothing asked for.

Every task has a priority, from P0 (your current focus and what blocks it) to P3 (parked but kept). The chief sets it when it adds the task.

Every task has a name too: 1 to 4 words, such as "Board names", so that you can tell one task from another without its id. The chief sets it when it adds the task, and no two open tasks share one. The chief can rename a task with `sage task <T> set name="<name>"`, and the decision trail keeps the old name.

To name many tasks at once, such as the open tasks of an older logbook, the chief runs `sage task names --file <file>`. The file has one task id, a space and its name on each line (`T12 Board names`). A bad line changes nothing.

In Codex, the chief uses the tools `task_set` and `task_names`.

A task that sage frames itself, such as the follow-up task of a finding, has no name. It shows a name from its title:

- the title's words before the first colon, or else its first words, with "…" when they are cut and no open bracket;
- never a name that another open task of the logbook shows, or another task of its milestone, also an ended one (a name given by hand counts as taken);
- its id when no such words are free, or when they break a name rule.

A tiny task's route is only the build: it has no review and no QA, so it has no cycle. It is clean when its checks pass on its commit.

A **docs-only** pull request can omit the usual review cycles after its checks pass. A review that the chief added to the task must still be clean. A later commit that changes another file brings the cycles back.

Documentation is a Markdown or picture file under a `docs` folder, or a README, CHANGELOG, LICENSE or CONTRIBUTING file, never executable and outside dot folders such as `.github`. Code, config and `.txt` files under `docs`, and skill, agent and principle files, are not documentation: skills, agents and principles steer agents.

An instruction file of the agents (`AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `CLAUDE.local.md` or a `.claude/rules` file) and a file that one of them imports with `@` steer agents too. A pull request that changes one is not docs-only, also in a `docs` folder, so it needs the reviews of its task's route. See [Docs-only pull requests](autopilot.md#what-a-merge-needs).

A risk flag adds the security review, and then a tiny task needs 2 clean cycles too. An arena adds the code review, and then a tiny task needs 1 clean cycle of that review, with no QA.

## Where you get sage: the stable branch

Both plugin catalogs (Claude Code and Codex) take sage from the `stable` branch of the repository, not from `main`. A change merges into `main`, and `stable` follows only after the change passed its reviews. So when you update sage, you get only reviewed versions.

- **The rule.** The chief moves `stable` to the newest commit of `main` where each commit since `stable` passes, with CI passed on `main` for that commit.
- **A commit that passes.** GitHub says which pull request merged it, and the merge check finds that pull request's head clean: the same clean cycles and checks-pass that a merge needs, with no open medium or high finding of its tasks. A commit also passes when a commit at or before the target reverts it exactly (the same `git patch-id`, so a partial or mixed revert counts as none).
- **What holds it.** A commit that GitHub links to no merged pull request (for example a direct push), a pull request whose head has no clean cycles (for example a hand merge), and a revert after the target hold `stable` before them. The task records of the logbook do not count: only GitHub's link and the verdicts on the head.
- **The move.** Only the chief moves `stable`, with the state tool: `sage stable` fetches `main` and `stable` from origin and prints the target, and `sage stable move --sha <target>` pushes it. The move checks that the commit is the target and comes after `stable`, and it never force-pushes.
- **When GitHub cannot answer.** When `gh` is offline, at a rate limit or not logged in, `stable` stays, and the line of the first commit that it could not read says what to do.
- **Other pushes.** In sage mode, the hook refuses any other push to `stable`.
- **When you update.** Wait for a quiet moment, when no lead or agent runs in any project.
- **Your update.** In Claude Code, run `claude plugin marketplace update sage`, then `claude plugin update sage@sage`, then start a new session ([why two commands](install.md#update)). In Codex, run `codex plugin marketplace upgrade sage`, then `codex plugin add sage@sage`, then start a new session.

### The setting

The stable rule is for a project that installs from a `stable` branch, such as sage's own repository. It is off by default. With it off, `sage stable` says that there is nothing to do, `sage stable move` is refused, the hook leaves pushes to a `stable` branch alone, and the chief does not move `stable` after a merge.

To turn it on for a project, the chief runs `sage config stable=yes` in that project. `sage config stable=no` turns it off.

### Set up stable once

The owner of the repository does these steps once:

1. Create the `stable` branch at the tip of `main` on GitHub.
2. Add a ruleset for `stable` on GitHub that restricts deletions and blocks force pushes. Do not select "Restrict updates": the chief's move is a normal push.
3. The chief merges the change that adds the stable rule, and CI passes on `main`.
4. The owner moves `stable` forward once by hand (see the next section), to the merge of that change.
5. The chief turns the setting on: `sage config stable=yes`.

### Move stable by hand

A waits line can say that the owner moves `stable` by hand, for example for a direct push to `main` that no pull request reviewed. Do this only after you read the change and accept it. Or revert the change in a new pull request, which sage reviews.

In a terminal, in your clone of the repository:

1. Run `git fetch origin`.
2. Read the commits that `stable` gets: `git log --oneline origin/stable..<sha>`, where `<sha>` is the commit that you accept.
3. Run `git push origin <sha>:refs/heads/stable`. The push is a normal push, so git refuses it when `stable` would move back.
4. Tell the chief. The next `sage stable` starts after that commit.

## The arena

An **arena** runs by default for the design of a large task of kind ui (a screen) or design. So you see several design options at once, combined into one final version. For another design with no clear answer, the chief can run one, and you can ask for one: `arena` or `arena 4`.

| Task | Arena |
| --- | --- |
| Large, of kind ui or design | Yes, by default, with the count in `sage config` (`arena`, 3 by default). Say `no arena` for the task, and the chief frames it with one designer; the state tool keeps your reason as a decision row |
| Any other task | Only when the chief decides, or when you say `arena` or `arena <n>` |

An arena costs more than one designer. The estimate: about 1 to 1.5 M tokens and about 1 hour of agent time for one design, against about 250 k tokens for one designer. This is an estimate from the size of the runs, because no arena has run in this project yet.

<a href="../assets/arena-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/arena-dark.svg">
  <img alt="The arena: one brief and a hidden rubric, three candidates each with a different angle, an arena judge, one final version. A final design goes to the PE check, then to you; a final build goes through the reviews and QA." src="../assets/arena-light.svg" width="100%">
</picture>
</a>

N candidates (3 by default) get the same brief, each with a different angle and its own branch. Each commits its artifact and opens no pull request.

A judge scores them against a rubric that they do not see. It makes a new branch from the best candidate, and grafts the best parts of the others into one final version. If the candidates disagree on the product, the judge gives you both choices with a recommendation through the chief, and goes on with your answer.

When the judge ends done, the chief shows you its scores, its base, its grafts, what it rejected and any candidate that produced nothing. You see this before a lead starts on a build, and before a design goes to you.

What happens next depends on the arena:

- **A build:** the judge opens a pull request from its branch, and that version goes through the reviews and QA of its route, like any build. A build arena runs only on a tiny or small task, or on a large task whose design may go ahead. A tiny arena gets the code review, because a graft is new code that nobody read.
- **A design:** the judge saves the final design as a page, and the PE checks it. Then the page goes to you like any large design (see [Routes](#routes)), and the build starts on a new branch from main. An arena on a large task is always a design arena: it stands for the task's design step.

Until a judge ends done, the task cannot reach you as ready, and an investigation cannot conclude: the state tool and the merge check refuse it. An abandoned task has no open arena step. A candidate's branch never merges, also for an abandoned task.

Candidate branches and pages stay until you delete them, and so does the judge's branch of a design. A merge deletes the branch that it lands, and its commits are in main. Worktrees go at the end of the task.
