# Tasks, milestones and releases

sage runs each request as one task, or as a milestone of several tasks. This page tells you how to link tasks, group them, and try an idea as a local sample first. [How sage works](how-it-works.md) gives each task's route and states.

## Waits

A task can wait for other tasks. Ask the chief, for example "T8 waits for T7".

- The task builds and merges only after each task that it waits for is merged or concluded. Its design and PE check can run meanwhile.
- A wait on an abandoned task is never met, so the chief asks you to remove or change it.
- Two tasks can share one pull request, for example a fix that closes both. Autopilot merges it only when each task passes its own reviews and QA on the head commit.

## Milestones

A milestone is one request that sage runs as several tasks for one goal, with one pilot task.

1. The chief frames every task first. Then it asks you one question: the goal, the pilot, and each task with what it waits for.
2. You answer approve, change or drop. No task of the milestone builds before you approve.
3. The pilot runs end to end and merges first. Each other task builds only after the pilot.

After "change", the chief proposes again and tells you what changed. After "drop", it takes each task out of the milestone.

## Releases

A release is a version that you ship, such as 1.0. It holds milestones and single tasks, and it is optional.

- Tell the chief to add a release, for example "add release 1.0", and which release a milestone or a task goes in.
- A task of a milestone is in its milestone's release.
- Nothing moves to another release by itself. When you say that a release ships, the chief moves each open milestone and single task to the next release.

The chief's `status` shows one line for each release, for example `release 1.0 · in progress · 1 of 10 tasks done`. The board in the chat lists the releases. In the browser, the panel of a task links to its release, and the jump box finds each one.

## Try a local sample

In a project with a [shared logbook](shared-logbooks.md), you can ask the chief for a local prototype with sample data before a change to the app. For example: "Show me a local sample where I choose pickup or delivery and see a confirmation." Use invented details.

- The chief gives you the file path. Each change that you ask for saves a new file, and earlier links still work.
- A sample uses no helpers, server, real data or external services. Its files stay on your Mac, in the project's `previews` folder in the sage worktrees area.
- A sample gives no approval or test credit. To change the app, ask for the change directly: the chief starts a normal task.
