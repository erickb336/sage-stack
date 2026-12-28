# Autopilot, reviews and merges

A task merges only through a pull request, after its reviews and QA are clean on its exact head commit. With autopilot on, sage merges a verified pull request by itself; with autopilot off, it waits for you. This page tells you what a merge needs and what you can set.

## Autopilot

Send `autopilot on` alone while sage mode is on, or `sage mode and autopilot on`. Autopilot starts off, and `autopilot off` or `sage mode off` turns it off ([Every phrase](sage-mode.md#every-phrase)).

With autopilot on, a verified pull request merges after its clean cycles on the same commit: 1 for a tiny, small or fix task, 2 for a large task or a task with a risk flag (the `cycles.*` settings on the [limits page](limits.md#the-limits)). A tiny task without a risk flag or an arena has no review and no QA, so it needs only its checks. With autopilot off, the chief prepares the pull request, its head commit and its evidence, and you merge it.

You can also merge a pull request on GitHub before sage is done with it. Tell the chief, and it runs `sage task <T> set state=merged`:

- **The merge:** when GitHub shows the pull request of your `origin` repository as merged into the default branch, the task is merged from any state but concluded.
- **The history:** it says that sage did not check that merge, unless the merge check would have passed on the records from before the merge. When sage cannot know that, the history says that sage did not check it.
- **A verified task:** sage records its merge also when GitHub cannot show it, because this record is the usual last step of sage's own merge. The history then says only `task set`: it claims no check. Else it says that sage checked the merge, or that it did not.
- **The branch of another task:** when the pull request comes from one, the chief also gives the reason why it counts.

When autopilot turns on, sage checks once whether GitHub requires a pull request for the default branch. If not, the confirmation adds one warning line with the steps to turn that rule on.

## What a merge needs

The merge check holds a pull request until all of these are true, on its exact head commit:

- **CI passes,** and the chief recorded it. No review or QA starts on a head before CI passes there. When [the full tests run on your Mac](limits.md#the-settings-of-a-project), their saved pass on that commit stands for CI.
- **The clean cycles:** each review and QA of the task's [route](how-it-works.md#routes) is clean on the head. A new commit starts again from cycle 1. A clean merge of main that keeps the pull request's own changes the same carries the cycles.
- **No open medium or high finding.** A low finding never blocks a merge.
- **No note on the task waits for an answer.** When you say something about the task in another chat, that session writes your words on the task. The session that has the task must read them and answer them ([One list of work](shared-logbooks.md#one-list-of-work)).
- **No "wait" of yours is open.** When you tell a session to wait with the task, your words hold the merge. An answer does not end the wait: only a line with `--owner done` of the session that has the task does, when your condition is met or you agree.
- **The lint check passes,** when the repository has lint rules. It checks only the lines that the pull request adds.
- **A teammate's approval,** when the project has `team_review=yes` ([Team review on GitHub](team-review.md)).

A **docs-only** pull request needs only its checks, and each review that the chief added to the task, whatever its size: every file is a page or a picture under a `docs` folder, or a README, CHANGELOG, LICENSE or CONTRIBUTING file. A skill, an agent file, a principle, an instruction file of the agents (`AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `CLAUDE.local.md` or a `.claude/rules` file) or a file that one of them imports with `@` is not documentation. To add paths for one project, ask the chief, for example `sage config docs_paths=guides/**`.

## Findings and repair rounds

Each review and QA run reports findings, each with a severity: high, medium or low.

| Finding | What happens |
| --- | --- |
| Medium or high, shown again by its proof | The lead fixes it in a repair round. The next full cycle on the new commit confirms the fix. |
| Medium, not shown again | The lead drops it and lists it in its report. |
| High, not shown again or with no proof | The chief decides. |
| Low | It stays on the task's polish list, or moves to a follow-up task. It never starts a round. |

A task has 3 repair rounds by default (`max_rounds`). After the last one, the task is held, and the chief asks you a [hold question](questions.md#a-hold-question).

When CI fails on a head, the lead repairs it in a round too. When CI fails on the commit of a repair, the lead repairs that in the same round, once for each round.

## The push rules

In sage mode, the hook checks each `git push` of the chief and of the agents, in Claude Code and in Codex. It refuses a push that:

- writes main, master or the remote's default branch: work reaches main only through a pull request;
- rewrites a branch on the remote, or has a force option: sage never force-pushes;
- writes a branch of a live task of another chief ([Shared logbooks](shared-logbooks.md));
- sends a tag, or writes `stable` when the project has `stable=yes`;
- sends a commit whose email is not the project's `commit_email` (see below);
- names no branch, when the hook cannot see which branch it sends. The refusal says: "Name the branch: `git push -u origin <branch>`".

When the branch is in a variable or a `$(…)`, the hook judges the push by the current checkout. When the folder is in one, or after `cd -`, it judges the current folder and the last folder that it could read ([rule 3](how-it-works.md#the-four-hard-rules) refuses a git command that throws work away there). So `git push origin "$(git branch --show-current)"` is refused in a checkout on main, and passes in a task's worktree.

A push of a task's branch to a local folder passes, and so does a push that fails in git's dry run, because git prints its own error.

The dry run sends no push option (`-o`, or the git setting `push.pushOption`): the remote reads none in a dry run.

No agent merges: only the chief, with the merge check, or you.

## The commit identity of agents

To keep a personal email out of a public repository, ask the chief to set the project's commit identity:

```sh
sage config commit_email=12345+name@users.noreply.github.com commit_name="Your Name"
```

- Each time the chief starts an agent, the hook writes that identity into the repository's git config, so each task worktree commits with it.
- At each push, the hook checks the author and committer email of each new commit. One commit with another email refuses the whole push, and nothing is sent.
- **The fix:** first run `git fetch <remote>` and push again. If the push is still refused, the agent runs the one rewrite line that the refusal gives, then pushes again.
- A merge commit, a root commit or another person's commit gets no rewrite line: the chief tells you, and you push it yourself.

## When a check is slow

Claude Code and Codex stop a hook at its time limit, so sage keeps each hook call inside a shorter deadline (on the [limits page](limits.md#the-limits)). A GitHub or git read that runs out refuses the merge, and the refusal says: "Run the merge again in a minute".

A push that names its branch goes on, when the name is not main. A push that names no branch is refused, and the refusal says to name it.

When the checkout does not have the newest merge into main, the merge check refuses with "Run git fetch origin, then merge again".
